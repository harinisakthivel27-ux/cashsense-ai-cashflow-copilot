import assert from 'node:assert/strict';
import test from 'node:test';
import { getDb } from '../server/db.ts';
import { categorizeTransactionsBatch } from '../server/services/categorizer.ts';
import type { LlmClient } from '../server/services/llm.ts';

test('user rule overrides built-in keyword rule, AI off yields Uncategorized, malformed LLM falls back safely', async () => {
  const db = getDb(':memory:');
  db.prepare(
    `INSERT INTO users (email, password_hash, display_name) VALUES ('test@example.com', 'hash', 'Test User')`
  ).run();
  const userId = 1;

  const businessCat = db
    .prepare("SELECT id FROM categories WHERE name = 'Business Tools'")
    .get() as { id: number };

  // User rule overrides built-in 'swiggy -> Food Delivery' into 'Business Tools'
  db.prepare('INSERT INTO category_rules (user_id, pattern, category_id) VALUES (?, ?, ?)').run(
    userId,
    'swiggy',
    businessCat.id
  );

  // 1. Test with AI disabled
  const offlineRes = await categorizeTransactionsBatch(
    db,
    userId,
    [
      { merchant: 'Swiggy', rawDescription: 'UPI/SWIGGY 123', amount: -50000 },
      { merchant: 'Mystery Vendor', rawDescription: 'POS/MYSTERY VENDOR', amount: -25000 },
    ],
    false
  );

  assert.equal(offlineRes.get('Swiggy')?.categoryName, 'Business Tools');
  assert.equal(offlineRes.get('Swiggy')?.source, 'user');
  assert.equal(offlineRes.get('Mystery Vendor')?.categoryName, 'Uncategorized');

  // 2. Test malformed/throwing mocked LLM fallback (never calls real API)
  const failingMockLlm: LlmClient = {
    async categorizeBatch() {
      throw new Error('Malformed JSON');
    },
    async writeNudge() {
      return '';
    },
  };

  const fallbackRes = await categorizeTransactionsBatch(
    db,
    userId,
    [{ merchant: 'Another Unknown', rawDescription: 'POS/ANOTHER UNKNOWN', amount: -10000 }],
    true,
    failingMockLlm
  );
  assert.equal(fallbackRes.get('Another Unknown')?.categoryName, 'Uncategorized');

  // 3. Test valid mocked LLM response + caching
  let llmCalls = 0;
  const mockLlm: LlmClient = {
    async categorizeBatch(merchants) {
      llmCalls += 1;
      return Object.fromEntries(merchants.map((m) => [m, 'Shopping']));
    },
    async writeNudge() {
      return 'Test nudge';
    },
  };

  const aiRes = await categorizeTransactionsBatch(
    db,
    userId,
    [{ merchant: 'Boutique Craft', rawDescription: 'POS/BOUTIQUE CRAFT', amount: -150000 }],
    true,
    mockLlm
  );
  assert.equal(aiRes.get('Boutique Craft')?.categoryName, 'Shopping');
  assert.equal(aiRes.get('Boutique Craft')?.source, 'ai');
  assert.equal(llmCalls, 1);

  // Second call for same merchant should hit cache and not call LLM again
  await categorizeTransactionsBatch(
    db,
    userId,
    [{ merchant: 'Boutique Craft', rawDescription: 'POS/BOUTIQUE CRAFT', amount: -150000 }],
    true,
    mockLlm
  );
  assert.equal(llmCalls, 1);
});
