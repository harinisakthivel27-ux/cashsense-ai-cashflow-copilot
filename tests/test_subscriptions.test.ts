import assert from 'node:assert/strict';
import test from 'node:test';
import { detectRecurringCharges } from '../server/services/subscriptions.ts';

test('detects monthly subscription with +-3 day jitter and ignores non-recurring merchant', () => {
  const subs = detectRecurringCharges([
    { merchant: 'Figma', date: '2026-08-12', amount: -120000 },
    { merchant: 'Figma', date: '2026-09-10', amount: -120000 }, // 29 days
    { merchant: 'Figma', date: '2026-10-12', amount: -120000 }, // 32 days
    { merchant: 'Swiggy', date: '2026-10-01', amount: -45000 },
    { merchant: 'Swiggy', date: '2026-10-04', amount: -82000 },
    { merchant: 'Swiggy', date: '2026-10-19', amount: -31000 },
  ]);

  assert.equal(subs.length, 1);
  assert.equal(subs[0].merchant, 'Figma');
  assert.equal(subs[0].cadence, 'monthly');
  assert.equal(subs[0].nextExpectedDate, '2026-11-11');
});

test('flags price hike on latest recurring renewal', () => {
  const subs = detectRecurringCharges([
    { merchant: 'Cultfit', date: '2026-07-18', amount: -149900 },
    { merchant: 'Cultfit', date: '2026-08-18', amount: -149900 },
    { merchant: 'Cultfit', date: '2026-09-18', amount: -149900 },
    { merchant: 'Cultfit', date: '2026-10-18', amount: -179900 },
  ]);

  assert.equal(subs.length, 1);
  assert.equal(subs[0].priceHikePct, 20);
  assert.equal(subs[0].possiblyForgotten, true);
});
