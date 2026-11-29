import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from './config.ts';
import { getDb } from './db.ts';
import type { PlanTier, UserProfile } from '../shared/types.ts';

export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
}

/**
 * Hashes a password with a per-user random salt using Node's built-in scrypt.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

interface TokenPayload {
  uid: number;
  exp: number;
}

export function signAuthToken(userId: number): string {
  const payload: TokenPayload = {
    uid: userId,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAuthToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function mapUserRow(row: Record<string, unknown>): UserProfile {
  return {
    id: Number(row.id),
    email: String(row.email),
    displayName: String(row.display_name),
    currencySymbol: String(row.currency_symbol),
    locale: String(row.locale),
    timezone: String(row.timezone),
    plan: (row.plan === 'pro' ? 'pro' : 'free') as PlanTier,
    safetyBuffer: Number(row.safety_buffer),
    incomeEstimateMode: String(row.income_estimate_mode) as UserProfile['incomeEstimateMode'],
    taxReservePct: Number(row.tax_reserve_pct),
    aiEnabled: Boolean(row.ai_enabled),
    createdAt: String(row.created_at),
  };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return;
  }

  const db = getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(payload.uid) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(401).json({ error: 'Account not found' });
    return;
  }

  req.user = mapUserRow(row);
  next();
}

/**
 * Paywall hook helper from AGENTS.md §9.
 * Free tier: tracking, categorization, 7-day forecast, 3 nudges/week.
 * Pro tier: full 45-day forecast, what-if sliders, unlimited nudges, goals automation.
 */
export function planAllows(
  user: UserProfile,
  feature: 'full_forecast' | 'what_if' | 'unlimited_nudges' | 'goals_automation'
): boolean {
  if (user.plan === 'pro') return true;
  // In free tier these features are gated until upgraded (or toggled in Settings for MVP testing)
  return !['full_forecast', 'what_if', 'unlimited_nudges', 'goals_automation'].includes(feature);
}

export function requirePlan(requiredPlan: PlanTier) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (requiredPlan === 'pro' && req.user.plan !== 'pro') {
      res.status(403).json({
        error: 'Pro plan required for this feature. You can toggle Pro in Settings for MVP testing.',
        code: 'PLAN_REQUIRED',
      });
      return;
    }
    next();
  };
}
