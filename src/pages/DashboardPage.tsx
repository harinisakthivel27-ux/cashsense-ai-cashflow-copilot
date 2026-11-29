import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, Sparkles, Upload } from 'lucide-react';
import { formatMoney } from '../../shared/money.ts';
import type { AccountRecord, ForecastResult, NudgeRecord, UserProfile } from '../../shared/types.ts';
import { IncomeExpenseBarChart, SpendingDoughnutChart } from '../components/Charts.tsx';
import type { AppRoute } from '../components/Layout.tsx';
import { apiFetch } from '../lib/api.ts';

interface DashboardPayload {
  user: UserProfile;
  accounts: AccountRecord[];
  forecast: ForecastResult;
  nudges: NudgeRecord[];
  spendingByCategory: Array<{ categoryName: string; color: string; total: number }>;
  monthlySeries: Array<{ month: string; income: number; expense: number }>;
  txCount: number;
}

export function DashboardPage({
  onNavigate,
  onOpenImport,
  onToast,
  refreshKey,
}: {
  onNavigate: (route: AppRoute) => void;
  onOpenImport: () => void;
  onToast: (text: string) => void;
  refreshKey: number;
}) {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshingNudges, setRefreshingNudges] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<DashboardPayload>('/api/dashboard');
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard, refreshKey]);

  const handleDismissNudge = async (id: number) => {
    await apiFetch(`/api/nudges/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isDismissed: true }),
    });
    setData((prev) => (prev ? { ...prev, nudges: prev.nudges.filter((n) => n.id !== id) } : prev));
  };

  const handleRefreshNudges = async () => {
    setRefreshingNudges(true);
    try {
      const res = await apiFetch<{ created: number }>('/api/nudges/refresh', { method: 'POST' });
      await loadDashboard();
      onToast(res.created > 0 ? `Generated ${res.created} new insight(s).` : 'Insights are up to date.');
    } finally {
      setRefreshingNudges(false);
    }
  };

  const handleLoadSample = async () => {
    setSeeding(true);
    try {
      await apiFetch('/api/workspace/load-sample', { method: 'POST' });
      await loadDashboard();
      onToast('Loaded 6 months of sample freelancer data.');
    } finally {
      setSeeding(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
        <div className="h-8 w-56 rounded-lg bg-[#E0F2FE]/60 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="cs-card p-5 h-28 bg-white animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="cs-card p-6 h-80 animate-pulse" />
          <div className="cs-card p-6 h-80 animate-pulse" />
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { user, forecast, nudges, spendingByCategory, monthlySeries, txCount } = data;
  const fmt = (minor: number) => formatMoney(minor, user.currencySymbol, user.locale);
  const nextShortfall = forecast.shortfalls[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A]">Cash-Flow Overview</h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            {forecast.allowedDays}-day outlook · {user.incomeEstimateMode} income estimate · Confidence: {forecast.confidence}
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenImport}
            className="cs-btn-primary px-4 py-2 text-sm inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Upload className="w-4 h-4" strokeWidth={1.75} />
            <span>Import CSV</span>
          </button>
        </div>
      </div>

      {/* Empty state for brand-new users */}
      {txCount === 0 && (
        <div className="cs-card p-8 text-center">
          <h2 className="text-lg font-bold text-[#0F172A]">Your ledger is empty</h2>
          <p className="text-sm text-[#64748B] mt-2 max-w-md mx-auto">
            Import your first bank CSV statement to detect subscriptions and forecast cash gaps, or load realistic freelancer sample data to explore right away.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button type="button" onClick={onOpenImport} className="cs-btn-primary px-5 py-2.5 text-sm">
              Import your first CSV
            </button>
            <button
              type="button"
              disabled={seeding}
              onClick={handleLoadSample}
              className="cs-btn-secondary px-5 py-2.5 text-sm"
            >
              {seeding ? 'Loading sample...' : 'Load sample demo data'}
            </button>
          </div>
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="cs-card p-5">
          <div className="text-xs font-medium text-[#64748B]">Current balance</div>
          <div className="text-2xl font-bold font-money text-[#0F172A] mt-1.5">
            {fmt(forecast.currentBalance)}
          </div>
          <div className="text-xs text-[#64748B] mt-2">
            Safety buffer: <span className="font-money text-[#0F172A]">{fmt(user.safetyBuffer)}</span>
          </div>
        </div>

        <div className="cs-card p-5">
          <div className="text-xs font-medium text-[#64748B]">Safe to spend (14 days)</div>
          <div
            className={`text-2xl font-bold font-money mt-1.5 ${
              forecast.safeToSpend < 0 ? 'text-[#DC2626]' : 'text-[#0369A1]'
            }`}
          >
            {fmt(forecast.safeToSpend)}
          </div>
          <div className="text-xs text-[#64748B] mt-2 tabular-nums">
            After {fmt(forecast.upcomingRecurring14d)} recurring
            {forecast.taxReserveAmount > 0 ? ` & ${fmt(forecast.taxReserveAmount)} tax` : ''}
          </div>
        </div>

        <div className="cs-card p-5">
          <div className="text-xs font-medium text-[#64748B]">Avg daily discretionary</div>
          <div className="text-2xl font-bold font-money text-[#0F172A] mt-1.5">
            {fmt(forecast.dailyVariableSpend)}
          </div>
          <div className="text-xs text-[#64748B] mt-2">Trailing 60-day non-recurring</div>
        </div>

        <div className="cs-card p-5">
          <div className="text-xs font-medium text-[#64748B]">Next shortfall risk</div>
          {nextShortfall ? (
            <>
              <div className="text-2xl font-bold font-money text-[#DC2626] mt-1.5">
                -{fmt(nextShortfall.shortfallAmount)}
              </div>
              <div className="text-xs text-[#DC2626] mt-2 font-medium">
                Lowest on {nextShortfall.lowestDate} ({fmt(nextShortfall.lowestBalance)})
              </div>
            </>
          ) : (
            <>
              <div className="text-2xl font-bold font-money text-[#059669] mt-1.5">Clear</div>
              <div className="text-xs text-[#64748B] mt-2">
                Above buffer for next {forecast.allowedDays} days
              </div>
            </>
          )}
        </div>
      </div>

      {/* Next Shortfall Spotlight + Proactive Nudges */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 cs-card p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#0F172A]">
                {nextShortfall ? 'Upcoming Cash Gap' : 'Runway Health'}
              </h2>
              {nextShortfall && <AlertTriangle className="w-4 h-4 text-[#DC2626]" strokeWidth={1.75} />}
            </div>

            {nextShortfall ? (
              <div className="mt-4 space-y-4">
                <p className="text-sm text-[#334155] leading-relaxed">
                  Projected balance dips to{' '}
                  <span className="font-semibold font-money text-[#DC2626]">
                    {fmt(nextShortfall.lowestBalance)}
                  </span>{' '}
                  on <span className="font-semibold">{nextShortfall.lowestDate}</span>, which is{' '}
                  <span className="font-semibold">{fmt(nextShortfall.shortfallAmount)}</span> below your safety buffer.
                </p>
                <div className="pt-3 border-t border-[#E2E8F0]">
                  <div className="text-xs font-medium text-[#64748B] mb-2">Top drivers in this window</div>
                  <ul className="space-y-2">
                    {nextShortfall.drivers.map((drv) => (
                      <li key={drv.label} className="flex items-center justify-between text-sm">
                        <span className="text-[#0F172A]">{drv.label}</span>
                        <span className="font-money text-[#0F172A]">{fmt(drv.amount)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-sm text-[#475569] leading-relaxed">
                Your projected balance stays above your {fmt(user.safetyBuffer)} safety buffer across the {forecast.allowedDays}-day window. Lowest point is{' '}
                <span className="font-money font-semibold text-[#0F172A]">
                  {fmt(forecast.lowestBalance)}
                </span>{' '}
                on {forecast.lowestDate}.
              </p>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-[#E2E8F0] flex items-center justify-between">
            <button
              type="button"
              onClick={() => onNavigate('forecast')}
              className="text-sm font-semibold text-[#0369A1] hover:underline"
            >
              Open forecast & What-If sliders →
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 cs-card p-6">
          <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#0284C7]" strokeWidth={1.75} />
              <h2 className="text-base font-bold text-[#0F172A]">Proactive Nudges</h2>
            </div>
            <button
              type="button"
              disabled={refreshingNudges}
              onClick={handleRefreshNudges}
              className="text-xs font-medium text-[#0369A1] hover:underline inline-flex items-center gap-1"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingNudges ? 'animate-spin' : ''}`} strokeWidth={1.75} />
              Refresh
            </button>
          </div>

          {nudges.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#64748B]">
              No active nudges right now. Click Refresh after adding transactions or adjusting settings.
            </div>
          ) : (
            <ul className="divide-y divide-[#E2E8F0]">
              {nudges.slice(0, 3).map((nudge) => (
                <li key={nudge.id} className="py-4 first:pt-3 last:pb-0">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <span
                          className={
                            nudge.severity === 'urgent'
                              ? 'text-[#DC2626]'
                              : nudge.severity === 'warn'
                              ? 'text-[#D97706]'
                              : 'text-[#0369A1]'
                          }
                        >
                          {nudge.severity === 'urgent'
                            ? 'Action needed'
                            : nudge.severity === 'warn'
                            ? 'Heads up'
                            : 'Insight'}
                        </span>
                        <span className="text-[#94A3B8]">·</span>
                        <span className="text-[#0F172A]">{nudge.title}</span>
                      </div>
                      <p className="text-sm text-[#334155] mt-1 leading-relaxed">{nudge.body}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDismissNudge(nudge.id)}
                      className="text-xs text-[#64748B] hover:text-[#0F172A] whitespace-nowrap shrink-0"
                    >
                      Dismiss
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="cs-card p-6">
          <h2 className="text-base font-bold text-[#0F172A] mb-4">Spending by Category (30d)</h2>
          <SpendingDoughnutChart
            data={spendingByCategory}
            currencySymbol={user.currencySymbol}
            locale={user.locale}
          />
        </div>

        <div className="cs-card p-6">
          <h2 className="text-base font-bold text-[#0F172A] mb-4">Monthly Income vs Expenses</h2>
          <IncomeExpenseBarChart
            data={monthlySeries}
            currencySymbol={user.currencySymbol}
            locale={user.locale}
          />
        </div>
      </div>
    </div>
  );
}
