import type {
  ForecastConfidence,
  ForecastDay,
  ForecastResult,
  ForecastScenario,
  IncomeEstimateMode,
  IncomeRecord,
  ShortfallDriver,
  ShortfallWindow,
  SubscriptionRecord,
  TransactionRecord,
} from '../../shared/types.ts';

export interface ForecastInput {
  startDate: string; // YYYY-MM-DD (typically today)
  currentBalance: number; // integer minor units
  safetyBuffer: number; // integer minor units
  incomeEstimateMode: IncomeEstimateMode;
  taxReservePct: number; // 0..50
  requestedDays: number; // e.g. 45
  allowedDays: number; // 7 for free, 45 for pro
  transactions: Pick<TransactionRecord, 'date' | 'amount' | 'merchant' | 'isRecurring'>[];
  subscriptions: Pick<
    SubscriptionRecord,
    'merchant' | 'amount' | 'cadence' | 'nextExpectedDate' | 'status'
  >[];
  manualIncomes: Pick<IncomeRecord, 'sourceName' | 'expectedAmount' | 'expectedDay' | 'isConfirmed'>[];
  scenario?: ForecastScenario;
}

function parseIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function addDays(iso: string, offset: number): string {
  const dt = parseIso(iso);
  dt.setUTCDate(dt.getUTCDate() + offset);
  return dt.toISOString().slice(0, 10);
}

function daysBetween(startIso: string, endIso: string): number {
  return Math.round((parseIso(endIso).getTime() - parseIso(startIso).getTime()) / 86400000);
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo));
}

function cadenceDays(cadence: 'weekly' | 'monthly' | 'yearly'): number {
  if (cadence === 'weekly') return 7;
  if (cadence === 'yearly') return 365;
  return 30;
}

function computeHistoryStats(
  transactions: Pick<TransactionRecord, 'date' | 'amount' | 'isRecurring'>[],
  startDate: string,
  mode: IncomeEstimateMode
): {
  historyMonths: number;
  confidence: ForecastConfidence;
  dailyVariableSpend: number;
  expectedMonthlyIncome: number;
  estimatedPayDay: number;
} {
  if (transactions.length === 0) {
    return {
      historyMonths: 0,
      confidence: 'low',
      dailyVariableSpend: 0,
      expectedMonthlyIncome: 0,
      estimatedPayDay: 28,
    };
  }

  const dates = transactions.map((t) => t.date).sort();
  const spanDays = Math.max(1, daysBetween(dates[0], startDate));
  const historyMonths = Math.max(1, Math.round((spanDays / 30) * 10) / 10);
  const confidence: ForecastConfidence =
    historyMonths < 2 ? 'low' : historyMonths < 4 ? 'medium' : 'high';

  // Trailing 60-day average daily non-recurring spend.
  const cutoff60 = addDays(startDate, -60);
  let nonRecurringSpendTotal = 0;
  for (const tx of transactions) {
    if (tx.amount < 0 && !tx.isRecurring && tx.date >= cutoff60 && tx.date <= startDate) {
      nonRecurringSpendTotal += Math.abs(tx.amount);
    }
  }
  const activeSpendWindow = Math.min(60, Math.max(14, spanDays));
  const dailyVariableSpend = Math.round(nonRecurringSpendTotal / activeSpendWindow);

  // Group last 6 months' positive income by YYYY-MM.
  const cutoff180 = addDays(startDate, -185);
  const monthlyTotals = new Map<string, number>();
  const incomeDays: number[] = [];

  for (const tx of transactions) {
    if (tx.amount > 0 && tx.date >= cutoff180 && tx.date <= startDate) {
      const ym = tx.date.slice(0, 7);
      monthlyTotals.set(ym, (monthlyTotals.get(ym) ?? 0) + tx.amount);
      incomeDays.push(Number.parseInt(tx.date.slice(8, 10), 10));
    }
  }

  const sortedTotals = [...monthlyTotals.values()].sort((a, b) => a - b);
  const p = mode === 'conservative' ? 0.25 : mode === 'optimistic' ? 0.75 : 0.5;
  const expectedMonthlyIncome = percentile(sortedTotals, p);

  const sortedDays = [...incomeDays].sort((a, b) => a - b);
  let estimatedPayDay = 28;
  if (sortedDays.length > 0) {
    if (mode === 'conservative') {
      estimatedPayDay = sortedDays[sortedDays.length - 1];
    } else if (mode === 'optimistic') {
      estimatedPayDay = sortedDays[0];
    } else {
      estimatedPayDay = percentile(sortedDays, 0.5);
    }
  }

  return {
    historyMonths,
    confidence,
    dailyVariableSpend,
    expectedMonthlyIncome,
    estimatedPayDay: Math.min(28, Math.max(1, estimatedPayDay)),
  };
}

function expandRecurringEvents(
  subscriptions: ForecastInput['subscriptions'],
  startDate: string,
  endDate: string,
  cancelledSet: Set<string>
): Array<{ date: string; merchant: string; amount: number }> {
  const events: Array<{ date: string; merchant: string; amount: number }> = [];
  for (const sub of subscriptions) {
    if (sub.status !== 'active') continue;
    if (cancelledSet.has(sub.merchant)) continue;

    const step = cadenceDays(sub.cadence);
    let cursor = sub.nextExpectedDate;
    while (cursor < startDate) {
      cursor = addDays(cursor, step);
    }
    while (cursor <= endDate) {
      events.push({ date: cursor, merchant: sub.merchant, amount: sub.amount });
      cursor = addDays(cursor, step);
    }
  }
  return events;
}

function buildIncomeEvents(
  startDate: string,
  endDate: string,
  manualIncomes: ForecastInput['manualIncomes'],
  expectedMonthlyIncome: number,
  estimatedPayDay: number,
  delayDays: number
): Array<{ date: string; source: string; amount: number }> {
  const events: Array<{ date: string; source: string; amount: number }> = [];
  const startDt = parseIso(startDate);
  const endDt = parseIso(endDate);

  // Iterate across each calendar month overlapping [startDate, endDate].
  let year = startDt.getUTCFullYear();
  let month = startDt.getUTCMonth();

  while (true) {
    const monthStart = new Date(Date.UTC(year, month, 1));
    if (monthStart > endDt) break;

    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    if (manualIncomes.length > 0) {
      for (const inc of manualIncomes) {
        const clampedDay = Math.min(daysInMonth, Math.max(1, inc.expectedDay));
        const baseIso = new Date(Date.UTC(year, month, clampedDay)).toISOString().slice(0, 10);
        const shiftedIso = addDays(baseIso, delayDays);
        if (shiftedIso >= startDate && shiftedIso <= endDate) {
          events.push({ date: shiftedIso, source: inc.sourceName, amount: inc.expectedAmount });
        }
      }
    } else if (expectedMonthlyIncome > 0) {
      const clampedDay = Math.min(daysInMonth, Math.max(1, estimatedPayDay));
      const baseIso = new Date(Date.UTC(year, month, clampedDay)).toISOString().slice(0, 10);
      const shiftedIso = addDays(baseIso, delayDays);
      if (shiftedIso >= startDate && shiftedIso <= endDate) {
        events.push({ date: shiftedIso, source: 'Estimated Client Income', amount: expectedMonthlyIncome });
      }
    }

    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
  }

  return events;
}

/**
 * Pure deterministic cash-flow projection engine (AGENTS.md §8.3).
 * Never uses LLM arithmetic; all balances and shortfalls are computed in integer minor units.
 */
export function computeCashFlowForecast(input: ForecastInput): ForecastResult {
  const horizon = Math.max(1, Math.min(input.requestedDays, input.allowedDays));
  const endDate = addDays(input.startDate, horizon - 1);
  const scenario = input.scenario ?? {};
  const cancelledSet = new Set(scenario.cancelledSubscriptionMerchants ?? []);
  const delayDays = Math.max(0, Math.round(scenario.incomeDelayDays ?? 0));
  const oneTimeExpenseMinor = Math.max(0, Math.round(scenario.oneTimeExpenseMinor ?? 0));
  const oneTimeDate =
    oneTimeExpenseMinor > 0
      ? addDays(input.startDate, Math.max(0, Math.round(scenario.oneTimeExpenseDayOffset ?? 5)))
      : null;

  const stats = computeHistoryStats(input.transactions, input.startDate, input.incomeEstimateMode);
  const recurringEvents = expandRecurringEvents(input.subscriptions, input.startDate, endDate, cancelledSet);
  const incomeEvents = buildIncomeEvents(
    input.startDate,
    endDate,
    input.manualIncomes,
    stats.expectedMonthlyIncome,
    stats.estimatedPayDay,
    delayDays
  );

  // Compute upcoming recurring charges over next 14 days and optional tax reserve for "safe to spend".
  const day14 = addDays(input.startDate, 14);
  const upcomingRecurring14d = recurringEvents
    .filter((ev) => ev.date <= day14)
    .reduce((sum, ev) => sum + ev.amount, 0);

  const cutoff30 = addDays(input.startDate, -30);
  const last30dIncome = input.transactions
    .filter((t) => t.amount > 0 && t.date >= cutoff30 && t.date <= input.startDate)
    .reduce((sum, t) => sum + t.amount, 0);
  const taxReserveAmount =
    input.taxReservePct > 0 ? Math.round((last30dIncome * input.taxReservePct) / 100) : 0;

  const safeToSpend = input.currentBalance - upcomingRecurring14d - taxReserveAmount;

  const days: ForecastDay[] = [];
  let runningBalance = input.currentBalance;
  let lowestBalance = input.currentBalance;
  let lowestDate = input.startDate;

  for (let i = 0; i < horizon; i++) {
    const date = addDays(input.startDate, i);
    const incomeDelta = incomeEvents
      .filter((ev) => ev.date === date)
      .reduce((sum, ev) => sum + ev.amount, 0);

    let recurringDelta = recurringEvents
      .filter((ev) => ev.date === date)
      .reduce((sum, ev) => sum + ev.amount, 0);

    if (oneTimeDate === date) {
      recurringDelta += oneTimeExpenseMinor;
    }

    const variableDelta = i === 0 ? 0 : stats.dailyVariableSpend;
    runningBalance = runningBalance + incomeDelta - recurringDelta - variableDelta;

    if (runningBalance < lowestBalance) {
      lowestBalance = runningBalance;
      lowestDate = date;
    }

    days.push({
      date,
      balance: runningBalance,
      lowConfidence: stats.confidence === 'low' || i >= 30,
      incomeDelta,
      recurringDelta,
      variableDelta,
    });
  }

  // Group consecutive days below safetyBuffer into ShortfallWindows with top 3 drivers.
  const shortfalls: ShortfallWindow[] = [];
  let activeStartIdx: number | null = null;

  for (let i = 0; i <= days.length; i++) {
    const inShortfall = i < days.length && days[i].balance < input.safetyBuffer;
    if (inShortfall && activeStartIdx === null) {
      activeStartIdx = i;
    } else if (!inShortfall && activeStartIdx !== null) {
      const windowSlice = days.slice(activeStartIdx, i);
      let winLowest = windowSlice[0];
      for (const d of windowSlice) {
        if (d.balance < winLowest.balance) winLowest = d;
      }

      const startIso = windowSlice[0].date;
      const endIso = windowSlice[windowSlice.length - 1].date;
      const driverTotals = new Map<string, ShortfallDriver>();

      // Include outflows from forecast start through end of shortfall window that drove balance down.
      for (const ev of recurringEvents) {
        if (ev.date <= endIso) {
          const prev = driverTotals.get(ev.merchant);
          driverTotals.set(ev.merchant, {
            label: ev.merchant,
            amount: (prev?.amount ?? 0) + ev.amount,
            kind: 'recurring',
          });
        }
      }

      if (oneTimeDate && oneTimeDate <= endIso && oneTimeExpenseMinor > 0) {
        driverTotals.set('One-time expense scenario', {
          label: 'One-time expense scenario',
          amount: oneTimeExpenseMinor,
          kind: 'one_time',
        });
      }

      const elapsedDays = Math.max(1, daysBetween(input.startDate, winLowest.date));
      const varTotal = stats.dailyVariableSpend * elapsedDays;
      if (varTotal > 0) {
        driverTotals.set('Daily variable spend', {
          label: 'Daily variable spend',
          amount: varTotal,
          kind: 'variable',
        });
      }

      const topDrivers = [...driverTotals.values()]
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 3);

      shortfalls.push({
        startDate: startIso,
        endDate: endIso,
        lowestDate: winLowest.date,
        lowestBalance: winLowest.balance,
        shortfallAmount: Math.max(0, input.safetyBuffer - winLowest.balance),
        drivers: topDrivers,
      });

      activeStartIdx = null;
    }
  }

  return {
    days,
    shortfalls,
    confidence: stats.confidence,
    historyMonths: stats.historyMonths,
    currentBalance: input.currentBalance,
    upcomingRecurring14d,
    taxReserveAmount,
    safeToSpend,
    dailyVariableSpend: stats.dailyVariableSpend,
    expectedMonthlyIncome: stats.expectedMonthlyIncome,
    allowedDays: input.allowedDays,
    requestedDays: input.requestedDays,
    lowestBalance,
    lowestDate,
  };
}
