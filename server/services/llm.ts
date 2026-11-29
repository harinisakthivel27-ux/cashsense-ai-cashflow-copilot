import { GoogleGenAI, Type } from '@google/genai';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../config.ts';

export class LLMUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LLMUnavailable';
  }
}

export interface LlmClient {
  categorizeBatch(
    merchants: string[],
    allowedCategories: string[],
    userId?: number,
    db?: DatabaseSync
  ): Promise<Record<string, string>>;
  writeNudge(
    facts: Record<string, unknown>,
    userId?: number,
    db?: DatabaseSync
  ): Promise<string>;
}

/**
 * Masks any digit sequence longer than 4 characters so account numbers,
 * card numbers, and phone numbers are never sent to the LLM.
 */
export function maskSensitiveDigits(text: string): string {
  return text
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, '[email]')
    .replace(/\d{5,}/g, '****');
}

function getAiClient(): GoogleGenAI {
  if (!config.geminiApiKey || config.geminiApiKey === 'MY_GEMINI_API_KEY') {
    throw new LLMUnavailable('Gemini API key is not configured');
  }
  return new GoogleGenAI({
    apiKey: config.geminiApiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withTimeoutAndRetry<T>(fn: () => Promise<T>, timeoutMs = 15000): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await Promise.race([
        fn(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new LLMUnavailable('LLM request timed out')), timeoutMs)
        ),
      ]);
      return result;
    } catch (err) {
      lastError = err;
    }
  }
  const msg = lastError instanceof Error ? lastError.message : 'LLM call failed';
  throw new LLMUnavailable(msg);
}

function logTokenUsage(
  db: DatabaseSync | undefined,
  userId: number | undefined,
  operation: string,
  usage?: { promptTokenCount?: number; candidatesTokenCount?: number }
): void {
  if (!db || !userId || !usage) return;
  try {
    db.prepare(
      'INSERT INTO llm_usage_logs (user_id, operation, model, prompt_tokens, output_tokens) VALUES (?, ?, ?, ?, ?)'
    ).run(
      userId,
      operation,
      config.geminiModel,
      usage.promptTokenCount ?? 0,
      usage.candidatesTokenCount ?? 0
    );
  } catch {
    // Non-fatal logging failure should never block categorization or nudges.
  }
}

function stripJsonFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
}

export const geminiLlmClient: LlmClient = {
  async categorizeBatch(
    merchants: string[],
    allowedCategories: string[],
    userId?: number,
    db?: DatabaseSync
  ): Promise<Record<string, string>> {
    if (merchants.length === 0) return {};
    const ai = getAiClient();
    const sanitized = merchants.slice(0, 25).map((m) => maskSensitiveDigits(m));

    const prompt = [
      'Assign each merchant string to exactly one category from the allowed list.',
      `Allowed categories: ${allowedCategories.join(', ')}.`,
      'If unsure, choose "Uncategorized".',
      `Merchants: ${JSON.stringify(sanitized)}`,
    ].join('\n');

    const response = await withTimeoutAndRetry(() =>
      ai.models.generateContent({
        model: config.geminiModel,
        contents: prompt,
        config: {
          systemInstruction:
            'Respond with JSON only, no prose, no code fences. Return an array of {merchant, category} objects.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                merchant: { type: Type.STRING },
                category: { type: Type.STRING },
              },
              required: ['merchant', 'category'],
            },
          },
        },
      })
    );

    logTokenUsage(db, userId, 'categorize_batch', response.usageMetadata);
    const cleaned = stripJsonFences(response.text ?? '[]');
    const parsed = JSON.parse(cleaned) as Array<{ merchant: string; category: string }>;
    const allowedSet = new Set(allowedCategories);
    const mapping: Record<string, string> = {};

    for (let i = 0; i < sanitized.length; i++) {
      const original = merchants[i];
      const match = parsed.find((item) => item.merchant === sanitized[i]) ?? parsed[i];
      if (match && allowedSet.has(match.category)) {
        mapping[original] = match.category;
      } else {
        mapping[original] = 'Uncategorized';
      }
    }
    return mapping;
  },

  async writeNudge(
    facts: Record<string, unknown>,
    userId?: number,
    db?: DatabaseSync
  ): Promise<string> {
    const ai = getAiClient();
    const safeFacts = JSON.parse(maskSensitiveDigits(JSON.stringify(facts)));

    const prompt = [
      'Write a calm, clear 1-2 sentence cash-flow nudge for a freelancer using ONLY these exact computed facts.',
      'Never invent, recalculate, or alter any numbers. Follow the format: what + when + why + one concrete action.',
      `Facts: ${JSON.stringify(safeFacts)}`,
    ].join('\n');

    const response = await withTimeoutAndRetry(() =>
      ai.models.generateContent({
        model: config.geminiModel,
        contents: prompt,
        config: {
          systemInstruction:
            'Respond with JSON only, no prose, no code fences. Return {"message": "..."}.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              message: { type: Type.STRING },
            },
            required: ['message'],
          },
        },
      })
    );

    logTokenUsage(db, userId, 'write_nudge', response.usageMetadata);
    const cleaned = stripJsonFences(response.text ?? '{}');
    const parsed = JSON.parse(cleaned) as { message?: string };
    if (!parsed.message || typeof parsed.message !== 'string') {
      throw new LLMUnavailable('Invalid nudge JSON response');
    }
    return parsed.message.trim();
  },
};
