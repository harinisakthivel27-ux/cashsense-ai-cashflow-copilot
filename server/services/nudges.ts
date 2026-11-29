import type { DatabaseSync } from 'node:sqlite';
import { formatMoney } from '../../shared/money.ts';
import type { ForecastResult, NudgeKind, NudgeSeverity, SubscriptionRecord, UserProfile } from '../../shared/types.ts';
import { geminiLlmClient, type LlmClient } from './llm.ts';

interface NudgeCandidate {
  kind: NudgeKind;
  title: string;
  severity: NudgeSeverity;
  relatedDate: string | null;
  facts: Record<string, unknown>;
  fallbackBody: string;
}

function buildCandidates(
  user: UserProfile,
  forecast: ForecastResult,
  subscriptions: SubscriptionRecord[]
): NudgeCandidate[] {
  const candidates: NudgeCandidate[] = [];
  const fmt = (minor: number) => formatMoney(minor, user.currencySymbol, user.locale);

  // 1. Shortfall alert nudge (highest urgency)
  if (forecast.shortfalls.length > 0) {
    const first = forecast.shortfalls[0];
    const driverList = first.drivers.map((d) => `${d.label} (${fmt(d.amount)})`).join(', ');
    const action =
      first.drivers[0]?.kind === 'recurring'
        ? `Consider pausing ${first.drivers[0].label} or invoicing a client early.`
        : 'Consider sending an outstanding client invoice early or trimming discretionary spend this week.';

    candidates.push({
      kind: 'shortfall',
      title: `Projected shortfall around ${first.lowestDate}`,
      severity: first.lowestBalance < 0 ? 'urgent' : 'warn',
      relatedDate: first.lowestDate,
      facts: {
        shortfallAmount: fmt(first.shortfallAmount),
        lowestBalance: fmt(first.lowestBalance),
        date: first.lowestDate,
        drivers: first.drivers.map((d) => ({ name: d.label, amount: fmt(d.amount) })),
        suggestedAction: action,
      },
      fallbackBody: `You may dip ${fmt(first.shortfallAmount)} below your safety buffer on ${first.lowestDate} (lowest balance ${fmt(first.lowestBalance)}). Main drivers: ${driverList || 'recurring bills'}. ${action}`,
    });
  }

  // 2. Price hike or forgotten subscription nudge
  const flaggedSub = subscriptions.find(
    (s) => s.status === 'active' && (s.priceHikePct >= 5 || s.possiblyForgotten)
  );
  if (flaggedSub) {
    const reason =
      flaggedSub.priceHikePct >= 5
        ? `rose by ${flaggedSub.priceHikePct}% to ${fmt(flaggedSub.amount)}/${flaggedSub.cadence}`
        : `looks unused outside automated ${fmt(flaggedSub.amount)}/${flaggedSub.cadence} renewals`;

    candidates.push({
      kind: 'subscription',
      title: `Review ${flaggedSub.merchant} subscription`,
      severity: flaggedSub.priceHikePct >= 10 ? 'warn' : 'info',
      relatedDate: flaggedSub.nextExpectedDate,
      facts: {
        merchant: flaggedSub.merchant,
        amount: fmt(flaggedSub.amount),
        cadence: flaggedSub.cadence,
        nextChargeDate: flaggedSub.nextExpectedDate,
        priceHikePct: flaggedSub.priceHikePct,
      },
      fallbackBody: `${flaggedSub.merchant} ${reason} (next charge ${flaggedSub.nextExpectedDate}). Cancel or ignore it on Subscriptions if you no longer use it.`,
    });
  }

  // 3. Tax reserve nudge when enabled
  if (user.taxReservePct > 0 && forecast.taxReserveAmount > 0) {
    candidates.push({
      kind: 'tax_reserve',
      title: `Tax reserve set aside (${user.taxReservePct}%)`,
      severity: 'info',
      relatedDate: null,
      facts: {
        taxReservePct: user.taxReservePct,
        reservedAmount: fmt(forecast.taxReserveAmount),
        safeToSpend: fmt(forecast.safeToSpend),
      },
      fallbackBody: `${fmt(forecast.taxReserveAmount)} is held back for your ${user.taxReservePct}% tax reserve, leaving ${fmt(forecast.safeToSpend)} safe to spend over the next 14 days.`,
    });
  }

  return candidates;
}

export async function generateNudgesForUser(
  db: DatabaseSync,
  user: UserProfile,
  forecast: ForecastResult,
  subscriptions: SubscriptionRecord[],
  llmClient: LlmClient = geminiLlmClient
): Promise<number> {
  const candidates = buildCandidates(user, forecast, subscriptions);
  if (candidates.length === 0) return 0;

  // Enforce free-tier cap: max 3 nudges per rolling 7 days.
  const recentCountRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM nudges
       WHERE user_id = ? AND datetime(created_at) >= datetime('now', '-7 days')`
    )
    .get(user.id) as { cnt: number };
  let remainingWeeklyQuota = user.plan === 'pro' ? 99 : Math.max(0, 3 - recentCountRow.cnt);

  let created = 0;
  const dedupeStmt = db.prepare(
    `SELECT id FROM nudges
     WHERE user_id = ? AND kind = ? AND title = ? AND datetime(created_at) >= datetime('now', '-7 days')
     LIMIT 1`
  );
  const insertStmt = db.prepare(
    `INSERT INTO nudges (user_id, kind, title, body, severity, related_date)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  for (const cand of candidates) {
    if (remainingWeeklyQuota <= 0) break;
    const dup = dedupeStmt.get(user.id, cand.kind, cand.title);
    if (dup) continue;

    let body = cand.fallbackBody;
    if (user.aiEnabled) {
      try {
        body = await llmClient.writeNudge(cand.facts, user.id, db);
      } catch {
        body = cand.fallbackBody;
      }
    }

    insertStmt.run(user.id, cand.kind, cand.title, body, cand.severity, cand.relatedDate);
    created += 1;
    remainingWeeklyQuota -= 1;
  }

  return created;
}
