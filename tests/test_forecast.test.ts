import assert from 'node:assert/strict';
import test from 'node:test';
import { formatMoney, parseMoneyToMinor } from '../shared/money.ts';
import { computeCashFlowForecast } from '../server/services/forecast.ts';

test('money helpers convert and format integer minor units without float drift', () => {
  assert.equal(parseMoneyToMinor('1,250.50'), 125050);
  assert.equal(parseMoneyToMinor('-499'), -49900);
  assert.equal(formatMoney(125050, '₹', 'en-IN'), '₹1,250.50');
  assert.equal(formatMoney(-600000, '₹', 'en-IN'), '-₹6,000');
});

test('forecast detects shortfall window and top drivers with steady vs irregular income', () => {
  const tx = [
    { date: '2026-06-28', amount: 3000000, merchant: 'Client A', isRecurring: false },
    { date: '2026-07-29', amount: 4500000, merchant: 'Client A', isRecurring: false },
    { date: '2026-08-27', amount: 2800000, merchant: 'Client A', isRecurring: false },
    { date: '2026-09-30', amount: 5000000, merchant: 'Client A', isRecurring: false },
    { date: '2026-10-15', amount: -100000, merchant: 'Swiggy', isRecurring: false },
    { date: '2026-10-20', amount: -200000, merchant: 'BigBasket', isRecurring: false },
  ];

  const subs = [
    {
      merchant: 'Urban Nest Rent',
      amount: 1800000,
      cadence: 'monthly' as const,
      nextExpectedDate: '2026-11-05',
      status: 'active' as const,
    },
    {
      merchant: 'Adobe Cloud',
      amount: 167500,
      cadence: 'monthly' as const,
      nextExpectedDate: '2026-11-08',
      status: 'active' as const,
    },
  ];

  const conservative = computeCashFlowForecast({
    startDate: '2026-11-01',
    currentBalance: 1500000, // ₹15,000 -> rent of ₹18,000 on Nov 5 creates shortfall
    safetyBuffer: 500000, // ₹5,000
    incomeEstimateMode: 'conservative',
    taxReservePct: 0,
    requestedDays: 45,
    allowedDays: 45,
    transactions: tx,
    subscriptions: subs,
    manualIncomes: [],
  });

  const average = computeCashFlowForecast({
    startDate: '2026-11-01',
    currentBalance: 1500000,
    safetyBuffer: 500000,
    incomeEstimateMode: 'average',
    taxReservePct: 0,
    requestedDays: 45,
    allowedDays: 45,
    transactions: tx,
    subscriptions: subs,
    manualIncomes: [],
  });

  assert.ok(conservative.shortfalls.length >= 1, 'Expected shortfall window when rent exceeds balance');
  assert.equal(conservative.shortfalls[0].drivers[0].label, 'Urban Nest Rent');
  assert.ok(
    conservative.expectedMonthlyIncome < average.expectedMonthlyIncome,
    'Conservative 25th percentile should be below median average income'
  );
  assert.equal(conservative.confidence, 'high');
});

test('manual invoice overrides estimated income and <2 months history gives low confidence', () => {
  const result = computeCashFlowForecast({
    startDate: '2026-11-01',
    currentBalance: 1000000,
    safetyBuffer: 200000,
    incomeEstimateMode: 'conservative',
    taxReservePct: 10,
    requestedDays: 30,
    allowedDays: 30,
    transactions: [{ date: '2026-10-20', amount: 2500000, merchant: 'Client B', isRecurring: false }],
    subscriptions: [],
    manualIncomes: [{ sourceName: 'Client B Invoice', expectedAmount: 4000000, expectedDay: 5, isConfirmed: true }],
  });

  assert.equal(result.confidence, 'low');
  const nov5 = result.days.find((d) => d.date === '2026-11-05');
  assert.equal(nov5?.incomeDelta, 4000000);
  assert.equal(result.taxReserveAmount, 250000); // 10% of 25,00,000
});
