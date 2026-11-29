import express from 'express';
import type { Request, Response } from 'express';
import {
  type AuthenticatedRequest,
  hashPassword,
  mapUserRow,
  planAllows,
  requireAuth,
  signAuthToken,
  verifyPassword,
} from './auth.ts';
import { config } from './config.ts';
import { getDb } from './db.ts';
import { ensureDemoUserExists, populateSampleWorkspaceForUser } from './seed.ts';
import { categorizeTransactionsBatch, normalizeMerchant } from './services/categorizer.ts';
import { computeCashFlowForecast } from './services/forecast.ts';
import { autoDetectColumns, type ColumnMapping, parseCsvText, previewCsvImport } from './services/importer.ts';
import { generateNudgesForUser } from './services/nudges.ts';
import { syncSubscriptionsForUser } from './services/subscriptions.ts';
import type {
  AccountRecord,
  CategoryRecord,
  ForecastScenario,
  GoalRecord,
  IncomeEstimateMode,
  IncomeRecord,
  NudgeRecord,
  SubscriptionRecord,
  TransactionRecord,
  UserProfile,
} from '../shared/types.ts';

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

// Simple in-memory sliding-window rate limiter for auth and upload endpoints
const rateBuckets = new Map<string, number[]>();
function rateLimit(maxHits: number, windowMs: number) {
  return (req: Request, res: Response, next: express.NextFunction): void => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const hits = (rateBuckets.get(key) ?? []).filter((ts) => now - ts < windowMs);
    if (hits.length >= maxHits) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    hits.push(now);
    rateBuckets.set(key, hits);
    next();
  };
}

function getUserBalance(userId: number): number {
  const db = getDb();
  const row = db
    .prepare('SELECT COALESCE(SUM(current_balance), 0) as total FROM accounts WHERE user_id = ?')
    .get(userId) as { total: number };
  return Number(row.total);
}

function getUserSubscriptions(userId: number): SubscriptionRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, user_id as userId, merchant, amount, cadence,
              last_charge_date as lastChargeDate, next_expected_date as nextExpectedDate,
              status, confidence, price_hike_pct as priceHikePct,
              possibly_forgotten as possiblyForgotten
       FROM subscriptions WHERE user_id = ? ORDER BY amount DESC`
    )
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    ...r,
    possiblyForgotten: Boolean(r.possiblyForgotten),
  })) as SubscriptionRecord[];
}

function getUserIncomes(userId: number): IncomeRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, user_id as userId, source_name as sourceName,
              expected_amount as expectedAmount, expected_day as expectedDay,
              is_confirmed as isConfirmed
       FROM incomes WHERE user_id = ? ORDER BY expected_day ASC`
    )
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({ ...r, isConfirmed: Boolean(r.isConfirmed) })) as IncomeRecord[];
}

function buildForecastForUser(user: UserProfile, requestedDays?: number, scenario?: ForecastScenario) {
  const db = getDb();
  const txRows = db
    .prepare('SELECT date, amount, merchant, is_recurring as isRecurring FROM transactions WHERE user_id = ?')
    .all(user.id) as Array<{ date: string; amount: number; merchant: string; isRecurring: number }>;

  const subs = getUserSubscriptions(user.id);
  const incomes = getUserIncomes(user.id);
  const currentBalance = getUserBalance(user.id);
  const allowedDays = planAllows(user, 'full_forecast')
    ? config.forecastDays
    : config.freeTierForecastDays;

  return computeCashFlowForecast({
    startDate: todayIsoDate(),
    currentBalance,
    safetyBuffer: user.safetyBuffer,
    incomeEstimateMode: user.incomeEstimateMode,
    taxReservePct: user.taxReservePct,
    requestedDays: requestedDays ?? config.forecastDays,
    allowedDays,
    transactions: txRows.map((t) => ({ ...t, isRecurring: Boolean(t.isRecurring) })),
    subscriptions: subs,
    manualIncomes: incomes,
    scenario: planAllows(user, 'what_if') ? scenario : undefined,
  });
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // --- AUTH ---
  router.post('/auth/register', rateLimit(15, 60_000), async (req: Request, res: Response) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const displayName = String(req.body?.displayName ?? '').trim() || 'Freelancer';

    if (!email || !email.includes('@') || password.length < 6) {
      res.status(400).json({ error: 'Enter a valid email and a password of at least 6 characters.' });
      return;
    }

    const db = getDb();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const hash = hashPassword(password);
    const result = db
      .prepare(
        `INSERT INTO users (email, password_hash, display_name, currency_symbol, locale, plan, safety_buffer, income_estimate_mode, tax_reserve_pct, ai_enabled)
         VALUES (?, ?, ?, ?, ?, 'free', ?, ?, 0, ?)`
      )
      .run(
        email,
        hash,
        displayName,
        config.currencySymbol,
        config.locale,
        config.safetyBufferMinor,
        config.incomeEstimateMode,
        config.aiEnabledDefault ? 1 : 0
      );

    const userId = Number(result.lastInsertRowid);
    db.prepare(
      'INSERT INTO accounts (user_id, name, type, opening_balance, current_balance) VALUES (?, ?, ?, 0, 0)'
    ).run(userId, 'Primary Bank Account', 'bank');

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
    const user = mapUserRow(userRow);
    const token = signAuthToken(user.id);
    res.status(201).json({ token, user });
  });

  router.post('/auth/login', rateLimit(20, 60_000), (req: Request, res: Response) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const db = getDb();
    const row = db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(email) as Record<string, unknown> | undefined;

    if (!row || !verifyPassword(password, String(row.password_hash))) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = mapUserRow(row);
    const token = signAuthToken(user.id);
    res.json({ token, user });
  });

  router.post('/auth/demo', rateLimit(20, 60_000), async (_req: Request, res: Response) => {
    const db = getDb();
    const demoUser = await ensureDemoUserExists(db, todayIsoDate());
    const token = signAuthToken(demoUser.id);
    res.json({ token, user: demoUser });
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.user });
  });

  // --- DASHBOARD ---
  router.get('/dashboard', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const db = getDb();
    const forecast = buildForecastForUser(user);
    const accounts = db
      .prepare(
        'SELECT id, user_id as userId, name, type, opening_balance as openingBalance, current_balance as currentBalance FROM accounts WHERE user_id = ?'
      )
      .all(user.id) as unknown as AccountRecord[];

    const nudges = db
      .prepare(
        `SELECT id, user_id as userId, kind, title, body, severity, related_date as relatedDate,
                is_read as isRead, is_dismissed as isDismissed, created_at as createdAt
         FROM nudges WHERE user_id = ? AND is_dismissed = 0
         ORDER BY CASE severity WHEN 'urgent' THEN 0 WHEN 'warn' THEN 1 ELSE 2 END, id DESC
         LIMIT 5`
      )
      .all(user.id) as Array<Record<string, unknown>>;

    // Spending by category (last 30 days expenses)
    const today = todayIsoDate();
    const cutoff30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const spendingByCategory = db
      .prepare(
        `SELECT COALESCE(c.name, 'Uncategorized') as categoryName,
                COALESCE(c.color, '#CBD5E1') as color,
                SUM(ABS(t.amount)) as total
         FROM transactions t
         LEFT JOIN categories c ON c.id = t.category_id
         WHERE t.user_id = ? AND t.amount < 0 AND t.date >= ? AND t.date <= ?
         GROUP BY categoryName, color
         ORDER BY total DESC`
      )
      .all(user.id, cutoff30, today) as Array<{ categoryName: string; color: string; total: number }>;

    // Monthly income vs expense (last 6 months)
    const monthlySeries = db
      .prepare(
        `SELECT substr(date, 1, 7) as month,
                SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END) as income,
                SUM(CASE WHEN amount < 0 THEN ABS(amount) ELSE 0 END) as expense
         FROM transactions
         WHERE user_id = ?
         GROUP BY month
         ORDER BY month DESC
         LIMIT 6`
      )
      .all(user.id) as Array<{ month: string; income: number; expense: number }>;

    const txCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM transactions WHERE user_id = ?').get(user.id) as {
        cnt: number;
      }
    ).cnt;

    res.json({
      user,
      accounts,
      forecast,
      nudges: nudges.map((n) => ({ ...n, isRead: Boolean(n.isRead), isDismissed: Boolean(n.isDismissed) })),
      spendingByCategory,
      monthlySeries: monthlySeries.reverse(),
      txCount,
    });
  });

  // --- SAMPLE DATA FOR EMPTY WORKSPACE ---
  router.post('/workspace/load-sample', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    await populateSampleWorkspaceForUser(db, req.user!, todayIsoDate());
    res.json({ ok: true });
  });

  // --- CATEGORIES ---
  router.get('/categories', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT id, user_id as userId, name, icon, color, is_income as isIncome, is_essential as isEssential
         FROM categories WHERE user_id IS NULL OR user_id = ? ORDER BY is_income DESC, name ASC`
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;
    res.json({
      categories: rows.map((r) => ({
        ...r,
        isIncome: Boolean(r.isIncome),
        isEssential: Boolean(r.isEssential),
      })) as CategoryRecord[],
    });
  });

  // --- TRANSACTIONS ---
  router.get('/transactions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
    const from = String(req.query.from ?? '').trim();
    const to = String(req.query.to ?? '').trim();

    let sql = `
      SELECT t.id, t.user_id as userId, t.account_id as accountId, t.date, t.amount,
             t.raw_description as rawDescription, t.merchant, t.category_id as categoryId,
             COALESCE(c.name, 'Uncategorized') as categoryName,
             COALESCE(c.color, '#CBD5E1') as categoryColor,
             t.category_source as categorySource, t.is_recurring as isRecurring, t.notes
      FROM transactions t
      LEFT JOIN categories c ON c.id = t.category_id
      WHERE t.user_id = ?
    `;
    const params: Array<string | number> = [userId];

    if (search) {
      sql += ' AND (LOWER(t.merchant) LIKE ? OR LOWER(t.raw_description) LIKE ? OR LOWER(t.notes) LIKE ?)';
      const like = `%${search}%`;
      params.push(like, like, like);
    }
    if (categoryId) {
      sql += ' AND t.category_id = ?';
      params.push(categoryId);
    }
    if (from) {
      sql += ' AND t.date >= ?';
      params.push(from);
    }
    if (to) {
      sql += ' AND t.date <= ?';
      params.push(to);
    }

    sql += ' ORDER BY t.date DESC, t.id DESC LIMIT 500';
    const db = getDb();
    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

    res.json({
      transactions: rows.map((r) => ({ ...r, isRecurring: Boolean(r.isRecurring) })) as TransactionRecord[],
    });
  });

  router.post('/transactions', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const db = getDb();
    const date = String(req.body?.date ?? todayIsoDate()).slice(0, 10);
    const amount = Math.round(Number(req.body?.amount ?? 0));
    const rawDescription = String(req.body?.rawDescription ?? '').trim();
    const notes = String(req.body?.notes ?? '').trim();
    let categoryId = req.body?.categoryId ? Number(req.body.categoryId) : null;
    let accountId = req.body?.accountId ? Number(req.body.accountId) : null;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !rawDescription || !Number.isFinite(amount) || amount === 0) {
      res.status(400).json({ error: 'Valid date, description, and non-zero amount are required.' });
      return;
    }

    if (!accountId) {
      const acc = db
        .prepare('SELECT id FROM accounts WHERE user_id = ? LIMIT 1')
        .get(user.id) as { id: number } | undefined;
      if (!acc) {
        const created = db
          .prepare('INSERT INTO accounts (user_id, name, type, opening_balance, current_balance) VALUES (?, ?, ?, 0, 0)')
          .run(user.id, 'Primary Bank', 'bank');
        accountId = Number(created.lastInsertRowid);
      } else {
        accountId = acc.id;
      }
    } else {
      const owned = db
        .prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?')
        .get(accountId, user.id);
      if (!owned) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
    }

    const merchant = normalizeMerchant(rawDescription);
    let source: 'rule' | 'ai' | 'user' = 'user';
    if (!categoryId) {
      const catMap = await categorizeTransactionsBatch(
        db,
        user.id,
        [{ merchant, rawDescription, amount }],
        user.aiEnabled
      );
      const match = catMap.get(merchant);
      categoryId = match?.categoryId ?? null;
      source = match?.source ?? 'rule';
    }

    const result = db
      .prepare(
        `INSERT INTO transactions
          (user_id, account_id, date, amount, raw_description, merchant, category_id, category_source, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(user.id, accountId, date, amount, rawDescription, merchant, categoryId, source, notes);

    db.prepare('UPDATE accounts SET current_balance = current_balance + ? WHERE id = ? AND user_id = ?').run(
      amount,
      accountId,
      user.id
    );

    syncSubscriptionsForUser(db, user.id);
    const id = Number(result.lastInsertRowid);
    res.status(201).json({ id });
  });

  router.patch('/transactions/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const txId = Number(req.params.id);
    const db = getDb();
    const existing = db
      .prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?')
      .get(txId, userId) as Record<string, unknown> | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }

    const categoryId =
      req.body?.categoryId !== undefined ? Number(req.body.categoryId) : Number(existing.category_id);
    const notes = req.body?.notes !== undefined ? String(req.body.notes) : String(existing.notes);
    const createRule = Boolean(req.body?.createRule);

    db.prepare(
      `UPDATE transactions
       SET category_id = ?, category_source = 'user', notes = ?
       WHERE id = ? AND user_id = ?`
    ).run(categoryId, notes, txId, userId);

    if (createRule && categoryId) {
      const pattern = String(existing.merchant).toLowerCase().trim();
      const existingRule = db
        .prepare('SELECT id FROM category_rules WHERE user_id = ? AND pattern = ?')
        .get(userId, pattern) as { id: number } | undefined;

      if (existingRule) {
        db.prepare('UPDATE category_rules SET category_id = ? WHERE id = ? AND user_id = ?').run(
          categoryId,
          existingRule.id,
          userId
        );
      } else {
        db.prepare('INSERT INTO category_rules (user_id, pattern, category_id) VALUES (?, ?, ?)').run(
          userId,
          pattern,
          categoryId
        );
      }

      // Apply rule to existing matching transactions too
      db.prepare(
        `UPDATE transactions SET category_id = ?, category_source = 'user'
         WHERE user_id = ? AND LOWER(merchant) LIKE ?`
      ).run(categoryId, userId, `%${pattern}%`);
    }

    res.json({ ok: true, previousCategoryId: existing.category_id ? Number(existing.category_id) : null });
  });

  router.post('/transactions/bulk-recategorize', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isFinite) : [];
    const categoryId = Number(req.body?.categoryId);
    if (ids.length === 0 || !categoryId) {
      res.status(400).json({ error: 'Select transactions and a target category.' });
      return;
    }

    const db = getDb();
    const placeholders = ids.map(() => '?').join(',');
    const previous = db
      .prepare(`SELECT id, category_id as categoryId FROM transactions WHERE user_id = ? AND id IN (${placeholders})`)
      .all(userId, ...ids) as Array<{ id: number; categoryId: number | null }>;

    db.prepare(
      `UPDATE transactions SET category_id = ?, category_source = 'user'
       WHERE user_id = ? AND id IN (${placeholders})`
    ).run(categoryId, userId, ...ids);

    res.json({ updated: previous.length, previous });
  });

  router.delete('/transactions/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const txId = Number(req.params.id);
    const db = getDb();
    const existing = db
      .prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?')
      .get(txId, userId) as Record<string, unknown> | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }

    db.prepare('DELETE FROM transactions WHERE id = ? AND user_id = ?').run(txId, userId);
    db.prepare('UPDATE accounts SET current_balance = current_balance - ? WHERE id = ? AND user_id = ?').run(
      Number(existing.amount),
      Number(existing.account_id),
      userId
    );
    syncSubscriptionsForUser(db, userId);
    res.json({ ok: true, deleted: existing });
  });

  router.get('/transactions/export.csv', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT t.date, t.merchant, t.raw_description as rawDescription, t.amount,
                COALESCE(c.name, 'Uncategorized') as categoryName, t.notes
         FROM transactions t
         LEFT JOIN categories c ON c.id = t.category_id
         WHERE t.user_id = ?
         ORDER BY t.date DESC`
      )
      .all(userId) as Array<{
      date: string;
      merchant: string;
      rawDescription: string;
      amount: number;
      categoryName: string;
      notes: string;
    }>;

    const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
    const lines = [
      'Date,Merchant,Description,Amount,Category,Notes',
      ...rows.map((r) =>
        [
          r.date,
          escapeCsv(r.merchant),
          escapeCsv(r.rawDescription),
          (r.amount / 100).toFixed(2),
          escapeCsv(r.categoryName),
          escapeCsv(r.notes),
        ].join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="cashsense-transactions.csv"');
    res.send(lines.join('\n'));
  });

  // --- CSV IMPORT (IN MEMORY, MAX 2MB) ---
  router.post('/import/preview', requireAuth, rateLimit(20, 60_000), (req: AuthenticatedRequest, res: Response) => {
    const csvText = String(req.body?.csvText ?? '');
    if (!csvText.trim()) {
      res.status(400).json({ error: 'CSV content is empty.' });
      return;
    }
    if (Buffer.byteLength(csvText, 'utf8') > 2 * 1024 * 1024) {
      res.status(413).json({ error: 'CSV file exceeds the 2 MB limit.' });
      return;
    }

    const { headers, rows } = parseCsvText(csvText);
    if (headers.length < 2 || rows.length === 0) {
      res.status(400).json({ error: 'Could not find header and data rows in CSV.' });
      return;
    }

    const customMapping = req.body?.mapping as ColumnMapping | undefined;
    const mapping = customMapping ?? autoDetectColumns(headers);

    if (!mapping) {
      res.json({
        needsMapping: true,
        headers,
        sampleRows: rows.slice(0, 5),
      });
      return;
    }

    const db = getDb();
    const preview = previewCsvImport(db, req.user!.id, rows, mapping);
    res.json({
      needsMapping: false,
      headers,
      mapping,
      ...preview,
    });
  });

  router.post('/import/commit', requireAuth, rateLimit(15, 60_000), async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const csvText = String(req.body?.csvText ?? '');
    const mapping = req.body?.mapping as ColumnMapping | undefined;

    if (!csvText.trim() || !mapping) {
      res.status(400).json({ error: 'Missing CSV data or column mapping.' });
      return;
    }
    if (Buffer.byteLength(csvText, 'utf8') > 2 * 1024 * 1024) {
      res.status(413).json({ error: 'CSV file exceeds the 2 MB limit.' });
      return;
    }

    const { rows } = parseCsvText(csvText);
    const db = getDb();
    const preview = previewCsvImport(db, user.id, rows, mapping);
    const toInsert = preview.rows.filter((r) => !r.isDuplicate);

    if (toInsert.length === 0) {
      res.json({ inserted: 0, skippedDuplicates: preview.duplicateCount });
      return;
    }

    let account = db
      .prepare('SELECT id FROM accounts WHERE user_id = ? LIMIT 1')
      .get(user.id) as { id: number } | undefined;
    if (!account) {
      const accRes = db
        .prepare('INSERT INTO accounts (user_id, name, type, opening_balance, current_balance) VALUES (?, ?, ?, 0, 0)')
        .run(user.id, 'Primary Bank', 'bank');
      account = { id: Number(accRes.lastInsertRowid) };
    }

    const withMerchant = toInsert.map((r) => ({
      ...r,
      merchant: normalizeMerchant(r.rawDescription),
    }));

    const catMap = await categorizeTransactionsBatch(
      db,
      user.id,
      withMerchant.map((i) => ({
        merchant: i.merchant,
        rawDescription: i.rawDescription,
        amount: i.amount,
      })),
      user.aiEnabled
    );

    const insertTx = db.prepare(`
      INSERT INTO transactions
        (user_id, account_id, date, amount, raw_description, merchant, category_id, category_source, import_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    let balanceDelta = 0;
    db.exec('BEGIN');
    try {
      for (const item of withMerchant) {
        const match = catMap.get(item.merchant);
        insertTx.run(
          user.id,
          account.id,
          item.date,
          item.amount,
          item.rawDescription,
          item.merchant,
          match?.categoryId ?? null,
          match?.source ?? 'rule',
          item.importHash
        );
        balanceDelta += item.amount;
      }
      db.prepare('UPDATE accounts SET current_balance = current_balance + ? WHERE id = ? AND user_id = ?').run(
        balanceDelta,
        account.id,
        user.id
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    syncSubscriptionsForUser(db, user.id);
    const forecast = buildForecastForUser(user);
    const subs = getUserSubscriptions(user.id);
    await generateNudgesForUser(db, user, forecast, subs);

    res.json({ inserted: withMerchant.length, skippedDuplicates: preview.duplicateCount });
  });

  // --- SUBSCRIPTIONS ---
  router.get('/subscriptions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    syncSubscriptionsForUser(db, req.user!.id);
    const subscriptions = getUserSubscriptions(req.user!.id);
    res.json({ subscriptions });
  });

  router.patch('/subscriptions/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const subId = Number(req.params.id);
    const status = String(req.body?.status ?? '');
    if (!['active', 'cancelled', 'ignored'].includes(status)) {
      res.status(400).json({ error: 'Invalid subscription status.' });
      return;
    }
    const db = getDb();
    const existing = db
      .prepare('SELECT id FROM subscriptions WHERE id = ? AND user_id = ?')
      .get(subId, userId);
    if (!existing) {
      res.status(404).json({ error: 'Subscription not found.' });
      return;
    }
    db.prepare('UPDATE subscriptions SET status = ? WHERE id = ? AND user_id = ?').run(status, subId, userId);
    res.json({ ok: true });
  });

  // --- FORECAST & WHAT-IF + KNOWN INCOMES ---
  router.get('/forecast', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const requestedDays = req.query.days ? Number(req.query.days) : config.forecastDays;
    const delayDays = req.query.incomeDelayDays ? Number(req.query.incomeDelayDays) : 0;
    const oneTimeExpenseMinor = req.query.oneTimeExpenseMinor ? Number(req.query.oneTimeExpenseMinor) : 0;
    const oneTimeExpenseDayOffset = req.query.oneTimeExpenseDayOffset
      ? Number(req.query.oneTimeExpenseDayOffset)
      : 5;
    const cancelledRaw = String(req.query.cancelled ?? '').trim();
    const cancelledSubscriptionMerchants = cancelledRaw
      ? cancelledRaw.split(',').map((s) => s.trim()).filter(Boolean)
      : [];

    const forecast = buildForecastForUser(user, requestedDays, {
      cancelledSubscriptionMerchants,
      incomeDelayDays: delayDays,
      oneTimeExpenseMinor,
      oneTimeExpenseDayOffset,
    });

    const subscriptions = getUserSubscriptions(user.id).filter((s) => s.status === 'active');
    const incomes = getUserIncomes(user.id);

    res.json({
      forecast,
      subscriptions,
      incomes,
      canUseProForecast: planAllows(user, 'full_forecast'),
      canUseWhatIf: planAllows(user, 'what_if'),
    });
  });

  router.post('/incomes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const sourceName = String(req.body?.sourceName ?? '').trim();
    const expectedAmount = Math.round(Number(req.body?.expectedAmount ?? 0));
    const expectedDay = Math.min(31, Math.max(1, Math.round(Number(req.body?.expectedDay ?? 28))));

    if (!sourceName || expectedAmount <= 0) {
      res.status(400).json({ error: 'Client name and positive expected amount are required.' });
      return;
    }

    const db = getDb();
    const result = db
      .prepare(
        'INSERT INTO incomes (user_id, source_name, expected_amount, expected_day, is_confirmed) VALUES (?, ?, ?, ?, 1)'
      )
      .run(userId, sourceName, expectedAmount, expectedDay);

    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  router.delete('/incomes/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    db.prepare('DELETE FROM incomes WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
    res.json({ ok: true });
  });

  // --- GOALS ---
  router.get('/goals', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const rows = db
      .prepare(
        'SELECT id, user_id as userId, name, target_amount as targetAmount, saved_amount as savedAmount, deadline FROM goals WHERE user_id = ? ORDER BY deadline ASC'
      )
      .all(req.user!.id) as Array<Omit<GoalRecord, 'suggestedWeeklyAmount'>>;

    const today = Date.now();
    const goals: GoalRecord[] = rows.map((g) => {
      const remaining = Math.max(0, g.targetAmount - g.savedAmount);
      const deadlineMs = new Date(`${g.deadline}T00:00:00Z`).getTime();
      const weeksLeft = Math.max(1, Math.ceil((deadlineMs - today) / (7 * 86400000)));
      return {
        ...g,
        suggestedWeeklyAmount: Math.ceil(remaining / weeksLeft),
      };
    });

    res.json({ goals, canAutomateGoals: planAllows(req.user!, 'goals_automation') });
  });

  router.post('/goals', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const name = String(req.body?.name ?? '').trim();
    const targetAmount = Math.round(Number(req.body?.targetAmount ?? 0));
    const savedAmount = Math.max(0, Math.round(Number(req.body?.savedAmount ?? 0)));
    const deadline = String(req.body?.deadline ?? '').slice(0, 10);

    if (!name || targetAmount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
      res.status(400).json({ error: 'Goal name, target amount, and valid deadline are required.' });
      return;
    }

    const db = getDb();
    const result = db
      .prepare('INSERT INTO goals (user_id, name, target_amount, saved_amount, deadline) VALUES (?, ?, ?, ?, ?)')
      .run(req.user!.id, name, targetAmount, savedAmount, deadline);
    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  router.patch('/goals/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const goalId = Number(req.params.id);
    const db = getDb();
    const existing = db
      .prepare('SELECT id, saved_amount as savedAmount FROM goals WHERE id = ? AND user_id = ?')
      .get(goalId, userId) as { id: number; savedAmount: number } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Goal not found.' });
      return;
    }

    const addAmount = Math.round(Number(req.body?.addAmount ?? 0));
    const newSaved =
      req.body?.savedAmount !== undefined
        ? Math.max(0, Math.round(Number(req.body.savedAmount)))
        : Math.max(0, existing.savedAmount + addAmount);

    db.prepare('UPDATE goals SET saved_amount = ? WHERE id = ? AND user_id = ?').run(newSaved, goalId, userId);
    res.json({ ok: true, savedAmount: newSaved });
  });

  router.delete('/goals/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    db.prepare('DELETE FROM goals WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
    res.json({ ok: true });
  });

  // --- NUDGES ---
  router.post('/nudges/refresh', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const db = getDb();
    const forecast = buildForecastForUser(user);
    const subs = getUserSubscriptions(user.id);
    const created = await generateNudgesForUser(db, user, forecast, subs);
    res.json({ created });
  });

  router.patch('/nudges/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const nudgeId = Number(req.params.id);
    const db = getDb();
    const existing = db
      .prepare('SELECT id FROM nudges WHERE id = ? AND user_id = ?')
      .get(nudgeId, userId);
    if (!existing) {
      res.status(404).json({ error: 'Nudge not found.' });
      return;
    }
    if (req.body?.isDismissed !== undefined) {
      db.prepare('UPDATE nudges SET is_dismissed = ? WHERE id = ? AND user_id = ?').run(
        req.body.isDismissed ? 1 : 0,
        nudgeId,
        userId
      );
    }
    if (req.body?.isRead !== undefined) {
      db.prepare('UPDATE nudges SET is_read = ? WHERE id = ? AND user_id = ?').run(
        req.body.isRead ? 1 : 0,
        nudgeId,
        userId
      );
    }
    res.json({ ok: true });
  });

  // --- WEEKLY SUMMARY ---
  router.get('/weekly', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const db = getDb();
    const today = todayIsoDate();
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);

    const txs = db
      .prepare(
        `SELECT t.id, t.date, t.amount, t.merchant, COALESCE(c.name, 'Uncategorized') as categoryName
         FROM transactions t
         LEFT JOIN categories c ON c.id = t.category_id
         WHERE t.user_id = ? AND t.date >= ? AND t.date <= ?
         ORDER BY t.date DESC`
      )
      .all(user.id, weekAgo, today) as Array<{
      id: number;
      date: string;
      amount: number;
      merchant: string;
      categoryName: string;
    }>;

    const totalInflow = txs.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
    const totalOutflow = txs.filter((t) => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount), 0);
    const forecast = buildForecastForUser(user);
    const nextRenewals = getUserSubscriptions(user.id)
      .filter((s) => s.status === 'active')
      .slice(0, 5);

    res.json({
      periodStart: weekAgo,
      periodEnd: today,
      totalInflow,
      totalOutflow,
      transactions: txs,
      forecast,
      nextRenewals,
    });
  });

  // --- SETTINGS, EXPORT & ACCOUNT DELETION ---
  router.patch('/settings', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const db = getDb();

    const displayName = String(req.body?.displayName ?? user.displayName).trim() || user.displayName;
    const currencySymbol = String(req.body?.currencySymbol ?? user.currencySymbol).slice(0, 4) || '₹';
    const locale = String(req.body?.locale ?? user.locale).slice(0, 16) || 'en-IN';
    const safetyBuffer = Math.max(0, Math.round(Number(req.body?.safetyBuffer ?? user.safetyBuffer)));
    const taxReservePct = Math.min(50, Math.max(0, Math.round(Number(req.body?.taxReservePct ?? user.taxReservePct))));
    const aiEnabled = req.body?.aiEnabled !== undefined ? Boolean(req.body.aiEnabled) : user.aiEnabled;
    const plan = req.body?.plan === 'pro' || req.body?.plan === 'free' ? req.body.plan : user.plan;
    const modeRaw = String(req.body?.incomeEstimateMode ?? user.incomeEstimateMode);
    const incomeEstimateMode: IncomeEstimateMode =
      modeRaw === 'average' || modeRaw === 'optimistic' ? modeRaw : 'conservative';

    db.prepare(
      `UPDATE users
       SET display_name = ?, currency_symbol = ?, locale = ?, safety_buffer = ?,
           income_estimate_mode = ?, tax_reserve_pct = ?, ai_enabled = ?, plan = ?
       WHERE id = ?`
    ).run(
      displayName,
      currencySymbol,
      locale,
      safetyBuffer,
      incomeEstimateMode,
      taxReservePct,
      aiEnabled ? 1 : 0,
      plan,
      user.id
    );

    if (req.body?.accountBalance !== undefined) {
      const newBal = Math.round(Number(req.body.accountBalance));
      if (Number.isFinite(newBal)) {
        const acc = db
          .prepare('SELECT id FROM accounts WHERE user_id = ? LIMIT 1')
          .get(user.id) as { id: number } | undefined;
        if (acc) {
          db.prepare('UPDATE accounts SET current_balance = ? WHERE id = ? AND user_id = ?').run(
            newBal,
            acc.id,
            user.id
          );
        }
      }
    }

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as Record<string, unknown>;
    res.json({ user: mapUserRow(updated) });
  });

  router.get('/account/export', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const db = getDb();
    const accounts = db.prepare('SELECT * FROM accounts WHERE user_id = ?').all(user.id);
    const transactions = db.prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY date DESC').all(user.id);
    const subscriptions = db.prepare('SELECT * FROM subscriptions WHERE user_id = ?').all(user.id);
    const goals = db.prepare('SELECT * FROM goals WHERE user_id = ?').all(user.id);
    const incomes = db.prepare('SELECT * FROM incomes WHERE user_id = ?').all(user.id);
    const rules = db.prepare('SELECT * FROM category_rules WHERE user_id = ?').all(user.id);

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="cashsense-data-export.json"');
    res.send(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          user,
          accounts,
          transactions,
          subscriptions,
          goals,
          incomes,
          categoryRules: rules,
        },
        null,
        2
      )
    );
  });

  router.delete('/account', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    const db = getDb();
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    res.json({ ok: true });
  });

  return router;
}
