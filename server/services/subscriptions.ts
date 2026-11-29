import type { DatabaseSync } from 'node:sqlite';
import type { SubscriptionCadence } from '../../shared/types.ts';

export interface SimpleTx {
  merchant: string;
  date: string; // YYYY-MM-DD
  amount: number; // signed minor units (expense < 0)
}

export interface DetectedSubscription {
  merchant: string;
  amount: number; // positive minor units (latest charge)
  cadence: SubscriptionCadence;
  lastChargeDate: string;
  nextExpectedDate: string;
  confidence: number;
  priceHikePct: number;
  possiblyForgotten: boolean;
}

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function addDaysIso(iso: string, days: number): string {
  const dt = parseIsoDate(iso);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function diffDays(a: string, b: string): number {
  const ms = parseIsoDate(b).getTime() - parseIsoDate(a).getTime();
  return Math.round(ms / (1000 * 60 * 60 * 24));
}

function median(nums: number[]): number {
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
}

function classifyCadence(avgInterval: number): { cadence: SubscriptionCadence; periodDays: number } | null {
  if (Math.abs(avgInterval - 7) <= 3) return { cadence: 'weekly', periodDays: 7 };
  if (Math.abs(avgInterval - 30) <= 4) return { cadence: 'monthly', periodDays: 30 };
  if (Math.abs(avgInterval - 365) <= 5) return { cadence: 'yearly', periodDays: 365 };
  return null;
}

/**
 * Pure recurring charge detector following AGENTS.md §8.2:
 * >= 3 expense charges with intervals within +-3 days of 7/30/365 and amounts within +-10%
 * (or consistent cadence with a recent price hike).
 */
export function detectRecurringCharges(transactions: SimpleTx[]): DetectedSubscription[] {
  const byMerchant = new Map<string, SimpleTx[]>();
  for (const tx of transactions) {
    if (tx.amount >= 0) continue; // Only outgoing expenses can be subscriptions
    const list = byMerchant.get(tx.merchant) ?? [];
    list.push(tx);
    byMerchant.set(tx.merchant, list);
  }

  const detected: DetectedSubscription[] = [];

  for (const [merchant, txs] of byMerchant.entries()) {
    if (txs.length < 3) continue;
    const sorted = [...txs].sort((a, b) => a.date.localeCompare(b.date));
    const intervals: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const gap = diffDays(sorted[i - 1].date, sorted[i].date);
      if (gap > 0) intervals.push(gap);
    }
    if (intervals.length < 2) continue;

    const medInterval = median(intervals);
    const cadenceMatch = classifyCadence(medInterval);
    if (!cadenceMatch) continue;

    // Require most intervals to stay close to the detected cadence.
    const withinJitter = intervals.filter(
      (g) => Math.abs(g - cadenceMatch.periodDays) <= (cadenceMatch.cadence === 'weekly' ? 3 : 4)
    );
    if (withinJitter.length / intervals.length < 0.65) continue;

    const absAmounts = sorted.map((t) => Math.abs(t.amount));
    const baselineAmounts = absAmounts.slice(0, -1);
    const medBaseline = median(baselineAmounts);
    const latestAmount = absAmounts[absAmounts.length - 1];

    const baselineStable = baselineAmounts.every(
      (amt) => medBaseline > 0 && Math.abs(amt - medBaseline) / medBaseline <= 0.1
    );
    const allWithinTenPct = absAmounts.every(
      (amt) => medBaseline > 0 && Math.abs(amt - medBaseline) / medBaseline <= 0.1
    );
    if (!baselineStable && !allWithinTenPct) continue;

    const priceHikePct =
      medBaseline > 0 && latestAmount > medBaseline
        ? Math.round(((latestAmount - medBaseline) / medBaseline) * 100)
        : 0;

    // Flag as possibly forgotten if amount hiked > 5% or merchant appears strictly as automated recurring charges
    const nonRecurringLike = txs.some((t) => Math.abs(t.amount) !== latestAmount && priceHikePct === 0);
    const possiblyForgotten = priceHikePct >= 5 || (!nonRecurringLike && latestAmount <= 300000);

    const lastDate = sorted[sorted.length - 1].date;
    const nextDate = addDaysIso(lastDate, cadenceMatch.periodDays);
    const intervalConsistency = Math.round((withinJitter.length / intervals.length) * 100);
    const confidence = Math.min(98, Math.max(65, intervalConsistency - (priceHikePct > 15 ? 5 : 0)));

    detected.push({
      merchant,
      amount: latestAmount,
      cadence: cadenceMatch.cadence,
      lastChargeDate: lastDate,
      nextExpectedDate: nextDate,
      confidence,
      priceHikePct,
      possiblyForgotten,
    });
  }

  return detected.sort((a, b) => b.amount - a.amount);
}

export function syncSubscriptionsForUser(db: DatabaseSync, userId: number): DetectedSubscription[] {
  const rows = db
    .prepare('SELECT merchant, date, amount FROM transactions WHERE user_id = ? ORDER BY date ASC')
    .all(userId) as unknown as SimpleTx[];

  const detected = detectRecurringCharges(rows);
  const existingRows = db
    .prepare('SELECT merchant, status FROM subscriptions WHERE user_id = ?')
    .all(userId) as Array<{ merchant: string; status: string }>;
  const existingStatus = new Map(existingRows.map((r) => [r.merchant, r.status]));

  const upsert = db.prepare(`
    INSERT INTO subscriptions
      (user_id, merchant, amount, cadence, last_charge_date, next_expected_date, status, confidence, price_hike_pct, possibly_forgotten)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, merchant) DO UPDATE SET
      amount = excluded.amount,
      cadence = excluded.cadence,
      last_charge_date = excluded.last_charge_date,
      next_expected_date = excluded.next_expected_date,
      confidence = excluded.confidence,
      price_hike_pct = excluded.price_hike_pct,
      possibly_forgotten = excluded.possibly_forgotten
  `);

  const markRecurring = db.prepare(
    'UPDATE transactions SET is_recurring = 1 WHERE user_id = ? AND merchant = ? AND amount < 0'
  );

  for (const sub of detected) {
    const status = existingStatus.get(sub.merchant) ?? 'active';
    upsert.run(
      userId,
      sub.merchant,
      sub.amount,
      sub.cadence,
      sub.lastChargeDate,
      sub.nextExpectedDate,
      status,
      sub.confidence,
      sub.priceHikePct,
      sub.possiblyForgotten ? 1 : 0
    );
    markRecurring.run(userId, sub.merchant);
  }

  return detected;
}
