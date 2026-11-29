import type { DatabaseSync } from 'node:sqlite';
import { hashPassword, mapUserRow } from './auth.ts';
import { computeCashFlowForecast } from './services/forecast.ts';
import { categorizeTransactionsBatch, normalizeMerchant } from './services/categorizer.ts';
import { generateNudgesForUser } from './services/nudges.ts';
import { syncSubscriptionsForUser } from './services/subscriptions.ts';
import type { IncomeRecord, SubscriptionRecord, TransactionRecord, UserProfile } from '../shared/types.ts';

function isoDaysAgo(baseDate: string, daysAgo: number): string {
  const [y, m, d] = baseDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - daysAgo);
  return dt.toISOString().slice(0, 10);
}

function isoOnDayMonthsAgo(baseDate: string, monthsAgo: number, day: number): string {
  const [y, m] = baseDate.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 - monthsAgo, 1));
  const maxDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const clamped = Math.min(maxDay, Math.max(1, day));
  target.setUTCDate(clamped);
  return target.toISOString().slice(0, 10);
}

export async function populateSampleWorkspaceForUser(
  db: DatabaseSync,
  user: UserProfile,
  todayIso: string
): Promise<void> {
  // Ensure user has a primary bank account
  let account = db
    .prepare('SELECT id FROM accounts WHERE user_id = ? LIMIT 1')
    .get(user.id) as { id: number } | undefined;

  if (!account) {
    const res = db
      .prepare('INSERT INTO accounts (user_id, name, type, opening_balance, current_balance) VALUES (?, ?, ?, ?, ?)')
      .run(user.id, 'HDFC Freelance Current', 'bank', 2850000, 2850000);
    account = { id: Number(res.lastInsertRowid) };
  }

  // Clear existing transactions/subscriptions/incomes/goals/nudges if re-seeding
  db.prepare('DELETE FROM transactions WHERE user_id = ?').run(user.id);
  db.prepare('DELETE FROM subscriptions WHERE user_id = ?').run(user.id);
  db.prepare('DELETE FROM incomes WHERE user_id = ?').run(user.id);
  db.prepare('DELETE FROM goals WHERE user_id = ?').run(user.id);
  db.prepare('DELETE FROM nudges WHERE user_id = ?').run(user.id);

  const rawEntries: Array<{ date: string; amount: number; desc: string; notes?: string }> = [];

  // 6 months of realistic variable freelancer income & recurring bills
  const clientRetainers = [3800000, 4600000, 3200000, 5400000, 4100000, 3600000];
  const secondaryGigs = [1450000, 0, 1800000, 950000, 1650000, 0];

  for (let m = 5; m >= 0; m--) {
    const retainerDay = m % 2 === 0 ? 27 : 29;
    const retainerDate = isoOnDayMonthsAgo(todayIso, m, retainerDay);
    if (retainerDate <= todayIso) {
      rawEntries.push({
        date: retainerDate,
        amount: clientRetainers[5 - m],
        desc: 'NEFT CR-PIXELCRAFT STUDIO RETAINER',
      });
    }

    if (secondaryGigs[5 - m] > 0) {
      const gigDate = isoOnDayMonthsAgo(todayIso, m, 14);
      if (gigDate <= todayIso) {
        rawEntries.push({
          date: gigDate,
          amount: secondaryGigs[5 - m],
          desc: 'IMPS CR-APEX SAAS DESIGN SPRINT',
        });
      }
    }

    // Monthly rent (1st-3rd of month -> guaranteed to land early in forecast window)
    const rentDate = isoOnDayMonthsAgo(todayIso, m, 2);
    if (rentDate <= todayIso) {
      rawEntries.push({
        date: rentDate,
        amount: -1800000,
        desc: 'UPI/RENT/URBAN NEST APARTMENTS',
      });
    }

    // Subscriptions landing across the month
    const adobeDate = isoOnDayMonthsAgo(todayIso, m, 8);
    if (adobeDate <= todayIso) {
      rawEntries.push({
        date: adobeDate,
        amount: -167500,
        desc: 'ECOM/ADOBE CREATIVE CLOUD',
      });
    }

    const figmaDate = isoOnDayMonthsAgo(todayIso, m, 12);
    if (figmaDate <= todayIso) {
      rawEntries.push({
        date: figmaDate,
        amount: -120000,
        desc: 'ECOM/FIGMA PROFESSIONAL',
      });
    }

    // Cult.fit gym with a sneaky 20% price hike on the latest charge!
    const gymDate = isoOnDayMonthsAgo(todayIso, m, 18);
    if (gymDate <= todayIso) {
      rawEntries.push({
        date: gymDate,
        amount: m === 0 || (m === 1 && gymDate <= todayIso) ? -179900 : -149900,
        desc: 'UPI/CULTFIT MEMBERSHIP RENEWAL',
      });
    }

    const netflixDate = isoOnDayMonthsAgo(todayIso, m, 21);
    if (netflixDate <= todayIso) {
      rawEntries.push({
        date: netflixDate,
        amount: -64900,
        desc: 'ECOM/NETFLIX INDIA',
      });
    }

    const jioDate = isoOnDayMonthsAgo(todayIso, m, 10);
    if (jioDate <= todayIso) {
      rawEntries.push({
        date: jioDate,
        amount: -99900,
        desc: 'UPI/JIO FIBER BROADBAND',
      });
    }
  }

  // Variable everyday freelancer expenses over last 60 days
  const variableSamples: Array<[number, number, string]> = [
    [2, -48500, 'UPI/SWIGGY ORDER 99214'],
    [4, -142000, 'UPI/BIGBASKET GROCERIES'],
    [6, -34000, 'UPI/UBER TRIP BANGALORE'],
    [9, -62000, 'UPI/ZOMATO DINNER'],
    [11, -245000, 'POS/AMAZON INDIA DESK LAMP'],
    [15, -89000, 'UPI/BLINKIT ESSENTIALS'],
    [19, -41000, 'UPI/RAPIDO & METRO'],
    [23, -155000, 'ECOM/AWS CLOUD SERVICES'],
    [26, -54000, 'UPI/THIRD WAVE COFFEE'],
    [30, -112000, 'UPI/APOLLO PHARMACY'],
    [34, -76000, 'UPI/SWIGGY INSTAMART'],
    [39, -189000, 'POS/DECATHLON SPORTS'],
    [44, -49000, 'UPI/UBER AIRPORT'],
    [49, -95000, 'UPI/ZOMATO PRO ORDER'],
    [54, -135000, 'UPI/BESCOM ELECTRICITY'],
  ];

  for (const [daysAgo, amt, desc] of variableSamples) {
    rawEntries.push({
      date: isoDaysAgo(todayIso, daysAgo),
      amount: amt,
      desc,
    });
  }

  // Anchor a known upcoming shortfall scenario by calibrating current balance around ₹19,400
  const calibratedBalance = 1940000;
  db.prepare('UPDATE accounts SET current_balance = ?, opening_balance = ? WHERE id = ?').run(
    calibratedBalance,
    calibratedBalance,
    account.id
  );

  const normalizedItems = rawEntries.map((entry) => ({
    ...entry,
    merchant: normalizeMerchant(entry.desc),
  }));

  const categories = await categorizeTransactionsBatch(
    db,
    user.id,
    normalizedItems.map((i) => ({
      merchant: i.merchant,
      rawDescription: i.desc,
      amount: i.amount,
    })),
    false // Use deterministic rules during initial seed so seeding is instant and offline-safe
  );

  const insertTx = db.prepare(`
    INSERT INTO transactions
      (user_id, account_id, date, amount, raw_description, merchant, category_id, category_source, is_recurring, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `);

  for (const item of normalizedItems) {
    const match = categories.get(item.merchant);
    insertTx.run(
      user.id,
      account.id,
      item.date,
      item.amount,
      item.desc,
      item.merchant,
      match?.categoryId ?? null,
      match?.source ?? 'rule',
      item.notes ?? ''
    );
  }

  // Known upcoming client invoice placed ~26 days ahead so rent & renewals create a clear shortfall window first
  const todayDay = Number.parseInt(todayIso.slice(8, 10), 10);
  const retainerDay = todayDay > 3 ? todayDay - 3 : 26;
  db.prepare(
    'INSERT INTO incomes (user_id, source_name, expected_amount, expected_day, is_confirmed) VALUES (?, ?, ?, ?, ?)'
  ).run(user.id, 'PixelCraft Studio Retainer', 3800000, retainerDay, 1);

  // Savings goals
  const goalDate1 = isoDaysAgo(todayIso, -120);
  const goalDate2 = isoDaysAgo(todayIso, -75);
  db.prepare(
    'INSERT INTO goals (user_id, name, target_amount, saved_amount, deadline) VALUES (?, ?, ?, ?, ?)'
  ).run(user.id, '3-Month Freelance Runway', 15000000, 5200000, goalDate1);
  db.prepare(
    'INSERT INTO goals (user_id, name, target_amount, saved_amount, deadline) VALUES (?, ?, ?, ?, ?)'
  ).run(user.id, 'Quarterly Advance Tax Vault', 4500000, 1850000, goalDate2);

  // Sync subscriptions & generate proactive nudges using deterministic templates
  syncSubscriptionsForUser(db, user.id);

  const txRows = db
    .prepare('SELECT date, amount, merchant, is_recurring as isRecurring FROM transactions WHERE user_id = ?')
    .all(user.id) as unknown as Pick<TransactionRecord, 'date' | 'amount' | 'merchant' | 'isRecurring'>[];

  const subRows = db
    .prepare(
      `SELECT id, user_id as userId, merchant, amount, cadence,
              last_charge_date as lastChargeDate, next_expected_date as nextExpectedDate,
              status, confidence, price_hike_pct as priceHikePct,
              possibly_forgotten as possiblyForgotten
       FROM subscriptions WHERE user_id = ?`
    )
    .all(user.id) as unknown as SubscriptionRecord[];

  const incomeRows = db
    .prepare(
      'SELECT id, user_id as userId, source_name as sourceName, expected_amount as expectedAmount, expected_day as expectedDay, is_confirmed as isConfirmed FROM incomes WHERE user_id = ?'
    )
    .all(user.id) as unknown as IncomeRecord[];

  const forecast = computeCashFlowForecast({
    startDate: todayIso,
    currentBalance: calibratedBalance,
    safetyBuffer: user.safetyBuffer,
    incomeEstimateMode: user.incomeEstimateMode,
    taxReservePct: user.taxReservePct,
    requestedDays: 45,
    allowedDays: 45,
    transactions: txRows.map((t) => ({ ...t, isRecurring: Boolean(t.isRecurring) })),
    subscriptions: subRows.map((s) => ({ ...s, possiblyForgotten: Boolean(s.possiblyForgotten) })),
    manualIncomes: incomeRows.map((i) => ({ ...i, isConfirmed: Boolean(i.isConfirmed) })),
  });

  await generateNudgesForUser(
    db,
    { ...user, aiEnabled: false, plan: 'pro' },
    forecast,
    subRows.map((s) => ({ ...s, possiblyForgotten: Boolean(s.possiblyForgotten) }))
  );
}

export async function ensureDemoUserExists(db: DatabaseSync, todayIso: string): Promise<UserProfile> {
  const existing = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get('demo@cashsense.app') as Record<string, unknown> | undefined;

  if (existing) {
    return mapUserRow(existing);
  }

  const passwordHash = hashPassword('demo1234');
  const res = db
    .prepare(
      `INSERT INTO users
        (email, password_hash, display_name, currency_symbol, locale, timezone, plan, safety_buffer, income_estimate_mode, tax_reserve_pct, ai_enabled)
       VALUES (?, ?, ?, '₹', 'en-IN', 'Asia/Kolkata', 'pro', 500000, 'conservative', 10, 1)`
    )
    .run('demo@cashsense.app', passwordHash, 'Aarav Mehta');

  const userRow = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(Number(res.lastInsertRowid)) as Record<string, unknown>;
  const user = mapUserRow(userRow);

  await populateSampleWorkspaceForUser(db, user, todayIso);
  return user;
}
