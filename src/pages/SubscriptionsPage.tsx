import { useCallback, useEffect, useState } from 'react';
import { formatMoney } from '../../shared/money.ts';
import type { SubscriptionRecord, SubscriptionStatus, UserProfile } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';

function monthlyEquivalent(sub: SubscriptionRecord): number {
  if (sub.cadence === 'weekly') return Math.round((sub.amount * 52) / 12);
  if (sub.cadence === 'yearly') return Math.round(sub.amount / 12);
  return sub.amount;
}

export function SubscriptionsPage({
  user,
  onToast,
}: {
  user: UserProfile;
  onToast: (text: string) => void;
}) {
  const [subs, setSubs] = useState<SubscriptionRecord[]>([]);
  const [filter, setFilter] = useState<'all' | SubscriptionStatus>('active');
  const [loading, setLoading] = useState(true);

  const loadSubs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ subscriptions: SubscriptionRecord[] }>('/api/subscriptions');
      setSubs(res.subscriptions);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSubs();
  }, [loadSubs]);

  const handleStatusChange = async (sub: SubscriptionRecord, status: SubscriptionStatus) => {
    await apiFetch(`/api/subscriptions/${sub.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    setSubs((prev) => prev.map((s) => (s.id === sub.id ? { ...s, status } : s)));
    onToast(`Marked ${sub.merchant} as ${status}.`);
  };

  const activeSubs = subs.filter((s) => s.status === 'active');
  const monthlyTotal = activeSubs.reduce((sum, s) => sum + monthlyEquivalent(s), 0);
  const yearlyTotal = monthlyTotal * 12;
  const visible = filter === 'all' ? subs : subs.filter((s) => s.status === filter);
  const fmt = (minor: number) => formatMoney(minor, user.currencySymbol, user.locale);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A]">Subscriptions & Recurring</h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            Automatically detected from 3+ charges with weekly, monthly, or yearly cadence
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-white border border-[#E2E8F0] rounded-lg self-start">
          {(['active', 'cancelled', 'ignored', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                filter === tab ? 'bg-[#F0F9FF] text-[#0369A1] font-semibold' : 'text-[#64748B]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="cs-card p-5">
          <div className="text-xs font-medium text-[#64748B]">Active monthly burn</div>
          <div className="text-2xl font-bold font-money text-[#0F172A] mt-1.5">{fmt(monthlyTotal)}</div>
          <div className="text-xs text-[#64748B] mt-1.5">{activeSubs.length} active recurring items</div>
        </div>
        <div className="cs-card p-5">
          <div className="text-xs font-medium text-[#64748B]">Annualized commitment</div>
          <div className="text-2xl font-bold font-money text-[#0369A1] mt-1.5">{fmt(yearlyTotal)}</div>
          <div className="text-xs text-[#64748B] mt-1.5">Projected 12-month cost</div>
        </div>
        <div className="cs-card p-5">
          <div className="text-xs font-medium text-[#64748B]">Attention flagged</div>
          <div className="text-2xl font-bold font-money text-[#D97706] mt-1.5">
            {activeSubs.filter((s) => s.possiblyForgotten || s.priceHikePct >= 5).length}
          </div>
          <div className="text-xs text-[#64748B] mt-1.5">Price hikes or possibly forgotten</div>
        </div>
      </div>

      {/* List */}
      <div className="cs-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 bg-[#F0F9FF] rounded animate-pulse" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#64748B]">
            No {filter === 'all' ? '' : filter} recurring charges found yet. Import 3+ months of statements to detect patterns.
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0]">
            {visible.map((sub) => (
              <div
                key={sub.id}
                className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F7FBFE] transition-colors"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#0F172A]">{sub.merchant}</span>
                    {sub.priceHikePct >= 5 && (
                      <span className="text-xs font-semibold text-[#DC2626]">
                        · Price rose +{sub.priceHikePct}%
                      </span>
                    )}
                    {sub.possiblyForgotten && sub.priceHikePct < 5 && (
                      <span className="text-xs font-medium text-[#D97706]">· Possibly forgotten</span>
                    )}
                  </div>
                  <div className="text-xs text-[#64748B] mt-1 tabular-nums">
                    {sub.cadence} · Last charged {sub.lastChargeDate} · Next expected {sub.nextExpectedDate} ·{' '}
                    {sub.confidence}% confidence
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4">
                  <div className="text-right">
                    <div className="font-bold font-money text-[#0F172A]">{fmt(sub.amount)}</div>
                    <div className="text-[11px] text-[#64748B]">per {sub.cadence.replace('ly', '')}</div>
                  </div>

                  <div className="flex items-center gap-2">
                    {sub.status !== 'active' && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(sub, 'active')}
                        className="cs-btn-secondary px-3 py-1.5 text-xs"
                      >
                        Reactivate
                      </button>
                    )}
                    {sub.status === 'active' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(sub, 'cancelled')}
                          className="cs-btn-secondary px-3 py-1.5 text-xs"
                        >
                          Mark cancelled
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(sub, 'ignored')}
                          className="text-xs text-[#64748B] hover:text-[#0F172A] px-2 py-1"
                        >
                          Ignore
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
