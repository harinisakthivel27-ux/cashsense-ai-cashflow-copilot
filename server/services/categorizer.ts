import type { DatabaseSync } from 'node:sqlite';
import type { CategorySource } from '../../shared/types.ts';
import { geminiLlmClient, type LlmClient } from './llm.ts';

export const BUILTIN_KEYWORD_RULES: Array<{ keywords: string[]; categoryName: string }> = [
  {
    keywords: ['swiggy', 'zomato', 'eatsure', 'dominos', 'pizza', 'starbucks', 'cafe', 'restaurant', 'biryani'],
    categoryName: 'Food Delivery',
  },
  {
    keywords: ['bigbasket', 'blinkit', 'zepto', 'instamart', 'dmart', 'supermarket', 'grocery', 'nature basket'],
    categoryName: 'Groceries',
  },
  {
    keywords: ['uber', 'ola', 'rapido', 'metro', 'irctc', 'indigo', 'makemytrip', 'petrol', 'fuel', 'shell'],
    categoryName: 'Transport',
  },
  {
    keywords: ['netflix', 'spotify', 'prime', 'hotstar', 'youtube', 'icloud', 'apple.com/bill', 'chatgpt', 'openai'],
    categoryName: 'Subscriptions',
  },
  {
    keywords: ['figma', 'adobe', 'notion', 'github', 'vercel', 'aws', 'google cloud', 'cloudflare', 'namecheap', 'slack', 'zoom', 'linear'],
    categoryName: 'Business Tools',
  },
  {
    keywords: ['rent', 'landlord', 'nobroker', 'housing', 'society', 'maintenance'],
    categoryName: 'Housing',
  },
  {
    keywords: ['airtel', 'jio', 'vi ', 'vodafone', 'electricity', 'bescom', 'tatapower', 'broadband', 'act fibernet', 'water bill', 'gas'],
    categoryName: 'Utilities',
  },
  {
    keywords: ['cult', 'gym', 'apollo', 'pharmeasy', '1mg', 'medplus', 'clinic', 'hospital', 'dental'],
    categoryName: 'Health & Fitness',
  },
  {
    keywords: ['amazon', 'flipkart', 'myntra', 'ajio', 'nykaa', 'ikea', 'decathlon'],
    categoryName: 'Shopping',
  },
  {
    keywords: ['income tax', 'gst', 'tds', 'advance tax', 'cleartax', 'challan'],
    categoryName: 'Taxes',
  },
  {
    keywords: ['transfer', 'self', 'cc payment', 'credit card bill', 'mutual fund', 'zerodha', 'groww'],
    categoryName: 'Transfers',
  },
  {
    keywords: ['client', 'invoice', 'retainer', 'upwork', 'fiverr', 'toptal', 'stripe', 'razorpay payout', 'wise', 'paypal'],
    categoryName: 'Client Income',
  },
];

/**
 * Extracts a clean normalized merchant label from messy bank/UPI descriptions.
 */
export function normalizeMerchant(rawDescription: string): string {
  const cleaned = rawDescription
    .replace(/^(upi|imps|neft|rtgs|pos|ecom|ach)[/-]/i, '')
    .replace(/\/\d{4,}.*$/g, '')
    .replace(/\b\d{5,}\b/g, '')
    .replace(/[^a-zA-Z0-9\s.&'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return 'Unknown Merchant';
  return cleaned
    .split(' ')
    .slice(0, 4)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export interface CategorizationMatch {
  categoryId: number;
  categoryName: string;
  source: CategorySource;
}

/**
 * Pure rule matching (user rules first, then built-in keyword rules).
 */
export function matchDeterministicCategory(
  merchantOrDesc: string,
  amount: number,
  userRules: Array<{ pattern: string; categoryId: number; categoryName: string }>,
  categoriesByName: Map<string, number>
): CategorizationMatch | null {
  const lower = merchantOrDesc.toLowerCase();

  // 1. User-created rules always take highest priority.
  for (const rule of userRules) {
    if (rule.pattern && lower.includes(rule.pattern.toLowerCase())) {
      return {
        categoryId: rule.categoryId,
        categoryName: rule.categoryName,
        source: 'user',
      };
    }
  }

  // 2. Built-in keyword rules.
  for (const entry of BUILTIN_KEYWORD_RULES) {
    if (entry.keywords.some((kw) => lower.includes(kw))) {
      const catId = categoriesByName.get(entry.categoryName);
      if (catId) {
        return {
          categoryId: catId,
          categoryName: entry.categoryName,
          source: 'rule',
        };
      }
    }
  }

  // Fallback income rule when positive inflow has no expense rule hit.
  if (amount > 0 && (lower.includes('cr') || lower.includes('payout') || lower.includes('payment'))) {
    const incomeCat = categoriesByName.get('Client Income');
    if (incomeCat) {
      return { categoryId: incomeCat, categoryName: 'Client Income', source: 'rule' };
    }
  }

  return null;
}

export async function categorizeTransactionsBatch(
  db: DatabaseSync,
  userId: number,
  items: Array<{ id?: number; merchant: string; rawDescription: string; amount: number }>,
  aiEnabled: boolean,
  llmClient: LlmClient = geminiLlmClient
): Promise<Map<string, CategorizationMatch>> {
  const categories = db
    .prepare('SELECT id, name FROM categories WHERE user_id IS NULL OR user_id = ?')
    .all(userId) as Array<{ id: number; name: string }>;

  const categoriesByName = new Map(categories.map((c) => [c.name, c.id]));
  const uncategorizedId = categoriesByName.get('Uncategorized') ?? categories[0]?.id ?? 1;

  const userRules = db
    .prepare(
      `SELECT r.pattern, r.category_id as categoryId, c.name as categoryName
       FROM category_rules r
       JOIN categories c ON c.id = r.category_id
       WHERE r.user_id = ?`
    )
    .all(userId) as Array<{ pattern: string; categoryId: number; categoryName: string }>;

  const cachedRows = db
    .prepare(
      `SELECT m.merchant, m.category_id as categoryId, c.name as categoryName, m.source
       FROM merchant_cache m
       JOIN categories c ON c.id = m.category_id
       WHERE m.user_id = ?`
    )
    .all(userId) as Array<{ merchant: string; categoryId: number; categoryName: string; source: CategorySource }>;
  const cacheMap = new Map(cachedRows.map((r) => [r.merchant.toLowerCase(), r]));

  const results = new Map<string, CategorizationMatch>();
  const unknownMerchants: string[] = [];
  const unknownSet = new Set<string>();

  for (const item of items) {
    const combined = `${item.merchant} ${item.rawDescription}`;
    const ruleHit = matchDeterministicCategory(combined, item.amount, userRules, categoriesByName);
    if (ruleHit) {
      results.set(item.merchant, ruleHit);
      continue;
    }

    const cached = cacheMap.get(item.merchant.toLowerCase());
    if (cached) {
      results.set(item.merchant, {
        categoryId: cached.categoryId,
        categoryName: cached.categoryName,
        source: cached.source,
      });
      continue;
    }

    if (!unknownSet.has(item.merchant)) {
      unknownSet.add(item.merchant);
      unknownMerchants.push(item.merchant);
    }
  }

  // 3. LLM fallback for remaining unknown merchants in batches of 25.
  if (aiEnabled && unknownMerchants.length > 0) {
    const allowedNames = categories.map((c) => c.name);
    for (let i = 0; i < unknownMerchants.length; i += 25) {
      const chunk = unknownMerchants.slice(i, i + 25);
      try {
        const aiMapping = await llmClient.categorizeBatch(chunk, allowedNames, userId, db);
        const upsertCache = db.prepare(
          `INSERT INTO merchant_cache (user_id, merchant, category_id, source)
           VALUES (?, ?, ?, 'ai')
           ON CONFLICT(user_id, merchant) DO UPDATE SET category_id = excluded.category_id, source = 'ai'`
        );
        for (const merchant of chunk) {
          const catName = aiMapping[merchant] ?? 'Uncategorized';
          const catId = categoriesByName.get(catName) ?? uncategorizedId;
          const resolvedName = categoriesByName.has(catName) ? catName : 'Uncategorized';
          results.set(merchant, { categoryId: catId, categoryName: resolvedName, source: 'ai' });
          upsertCache.run(userId, merchant, catId);
        }
      } catch {
        // AI unavailable or malformed response: gracefully fall back to Uncategorized.
        for (const merchant of chunk) {
          results.set(merchant, {
            categoryId: uncategorizedId,
            categoryName: 'Uncategorized',
            source: 'rule',
          });
        }
      }
    }
  } else {
    for (const merchant of unknownMerchants) {
      results.set(merchant, {
        categoryId: uncategorizedId,
        categoryName: 'Uncategorized',
        source: 'rule',
      });
    }
  }

  return results;
}
