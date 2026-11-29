import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { formatMoney } from '../../shared/money.ts';
import type { ForecastResult, SubscriptionRecord, UserProfile } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';

interface WeeklyPayload {
  periodStart: string;
  periodEnd: string;
  totalInflow: number;
  totalOutflow: number;
  transactions: Array<{
    id: number;
    date: string;
    amount: number;
    merchant: string;
    categoryName: string;
  }>;
  forecast: ForecastResult;
  nextRenewals: SubscriptionRecord[];
}

export function WeeklyPage({ user }: { user: UserProfile }) {
  const [data, setData] = useState<WeeklyPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      try {
        const res = await apiFetch<WeeklyPayload>('/api/weekly');
        setData(res);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading || !data) {
    return <div className="cs-card p-8 h-64 animate-pulse" />;
  }

  const fmt = (minor: number) => formatMoney(minor, user.currencySymbol, user.locale);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A]">Weekly Cash-Flow Digest</h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            {data.periodStart} to {data.periodEnd} · Prepared for {user.displayName}
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="no-print cs-btn-secondary px-4 py-2 text-xs inline-flex items-center gap-1.5"
        >
          <Printer className="w-4 h-4" strokeWidth={1.75} />
          Print summary
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="cs-card p-5">
          <div className="text-xs text-[#64748B]">7-day inflows</div>
          <div className="text-2xl font-bold font-money text-[#059669] mt-1">{fmt(data.totalInflow)}</div>
        </div>
        <div className="cs-card p-5">
          <div className="text-xs text-[#64748B]">7-day outflows</div>
          <div className="text-2xl font-bold font-money text-[#0F172A] mt-1">{fmt(data.totalOutflow)}</div>
        </div>
        <div className="cs-card p-5">
          <div className="text-xs text-[#64748B]">Lowest projected balance</div>
          <div
            className={`text-2xl font-bold font-money mt-1 ${
              data.forecast.lowestBalance < user.safetyBuffer ? 'text-[#DC2626]' : 'text-[#0369A1]'
            }`}
          >
            {fmt(data.forecast.lowestBalance)}
          </div>
          <div className="text-xs text-[#64748B] mt-1">on {data.forecast.lowestDate}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="cs-card p-6">
          <h2 className="text-base font-bold text-[#0F172A] mb-3">Transactions this week</h2>
          {data.transactions.length === 0 ? (
            <p className="text-sm text-[#64748B]">No transactions recorded in the last 7 days.</p>
          ) : (
            <ul className="divide-y divide-[#E2E8F0]">
              {data.transactions.map((tx) => (
                <li key={tx.id} className="py-2.5 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-medium text-[#0F172A]">{tx.merchant}</div>
                    <div className="text-xs text-[#64748B]">
                      {tx.date} · {tx.categoryName}
                    </div>
                  </div>
                  <span className={`font-money ${tx.amount > 0 ? 'text-[#059669]' : 'text-[#0F172A]'}`}>
                    {formatMoney(tx.amount, user.currencySymbol, user.locale, { showPlus: true })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="cs-card p-6">
          <h2 className="text-base font-bold text-[#0F172A] mb-3">Upcoming recurring renewals</h2>
          {data.nextRenewals.length === 0 ? (
            <p className="text-sm text-[#64748B]">No active recurring charges detected.</p>
          ) : (
            <ul className="divide-y divide-[#E2E8F0]">
              {data.nextRenewals.map((sub) => (
                <li key={sub.id} className="py-2.5 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-medium text-[#0F172A]">{sub.merchant}</div>
                    <div className="text-xs text-[#64748B]">
                      Next expected {sub.nextExpectedDate} · {sub.cadence}
                    </div>
                  </div>
                  <span className="font-money font-semibold text-[#0F172A]">{fmt(sub.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <p className="text-xs text-[#64748B] text-center">
        Estimates based on your past activity. Not financial advice.
      </p>
    </div>
  );
}
