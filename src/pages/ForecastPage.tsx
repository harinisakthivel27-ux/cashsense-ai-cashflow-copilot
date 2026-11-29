import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Download, Lock, Plus, Trash2 } from 'lucide-react';
import { formatMoney, parseMoneyToMinor } from '../../shared/money.ts';
import type { ForecastResult, IncomeRecord, SubscriptionRecord, UserProfile } from '../../shared/types.ts';
import { type ForecastChartHandle, ForecastLineChart } from '../components/Charts.tsx';
import type { AppRoute } from '../components/Layout.tsx';
import { apiFetch } from '../lib/api.ts';

interface ForecastPayload {
  forecast: ForecastResult;
  subscriptions: SubscriptionRecord[];
  incomes: IncomeRecord[];
  canUseProForecast: boolean;
  canUseWhatIf: boolean;
}

export function ForecastPage({
  user,
  onNavigate,
  onToast,
}: {
  user: UserProfile;
  onNavigate: (route: AppRoute) => void;
  onToast: (text: string) => void;
}) {
  const [data, setData] = useState<ForecastPayload | null>(null);
  const [loading, setLoading] = useState(true);

  // What-If Scenario controls
  const [cancelledMerchants, setCancelledMerchants] = useState<string[]>([]);
  const [incomeDelayDays, setIncomeDelayDays] = useState(0);
  const [oneTimeMajor, setOneTimeMajor] = useState(0);

  // Known client invoice form
  const [sourceName, setSourceName] = useState('');
  const [expectedAmountStr, setExpectedAmountStr] = useState('');
  const [expectedDay, setExpectedDay] = useState('28');

  const chartRef = useRef<ForecastChartHandle | null>(null);

  const loadForecast = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (cancelledMerchants.length > 0) params.set('cancelled', cancelledMerchants.join(','));
      if (incomeDelayDays > 0) params.set('incomeDelayDays', String(incomeDelayDays));
      if (oneTimeMajor > 0) params.set('oneTimeExpenseMinor', String(oneTimeMajor * 100));

      const res = await apiFetch<ForecastPayload>(`/api/forecast?${params.toString()}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [cancelledMerchants, incomeDelayDays, oneTimeMajor]);

  useEffect(() => {
    void loadForecast();
  }, [loadForecast]);

  const handleAddIncome = async (e: FormEvent) => {
    e.preventDefault();
    const minor = parseMoneyToMinor(expectedAmountStr);
    if (!sourceName.trim() || minor <= 0) return;
    await apiFetch('/api/incomes', {
      method: 'POST',
      body: JSON.stringify({
        sourceName: sourceName.trim(),
        expectedAmount: minor,
        expectedDay: Number(expectedDay),
      }),
    });
    setSourceName('');
    setExpectedAmountStr('');
    await loadForecast();
    onToast('Added expected client payment to forecast.');
  };

  const handleDeleteIncome = async (id: number) => {
    await apiFetch(`/api/incomes/${id}`, { method: 'DELETE' });
    await loadForecast();
    onToast('Removed client payment entry.');
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-48 bg-[#E0F2FE]/60 rounded animate-pulse" />
        <div className="cs-card p-6 h-80 animate-pulse" />
      </div>
    );
  }

  if (!data) return null;

  const { forecast, subscriptions, incomes, canUseProForecast, canUseWhatIf } = data;
  const fmt = (minor: number) => formatMoney(minor, user.currencySymbol, user.locale);

  const toggleSub = (merchant: string) => {
    setCancelledMerchants((prev) =>
      prev.includes(merchant) ? prev.filter((m) => m !== merchant) : [...prev, merchant]
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A]">Cash-Flow Forecast</h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            {forecast.allowedDays}-day projection · {forecast.historyMonths} months history · Confidence: {forecast.confidence}
          </p>
        </div>

        <button
          type="button"
          onClick={() => chartRef.current?.exportPng()}
          className="cs-btn-secondary px-4 py-2 text-xs inline-flex items-center gap-1.5 self-start whitespace-nowrap"
        >
          <Download className="w-4 h-4" strokeWidth={1.75} />
          Export PNG
        </button>
      </div>

      {/* Free-tier paywall notice */}
      {!canUseProForecast && (
        <div className="rounded-xl bg-[#F0F9FF] border border-[#BAE6FD] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Lock className="w-4 h-4 text-[#0284C7] mt-0.5 shrink-0" strokeWidth={1.75} />
            <div className="text-sm text-[#0369A1]">
              Free plan shows a <span className="font-semibold">7-day</span> forecast. Switch to Pro in Settings to unlock the full 45-day runway and What-If sliders.
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="cs-btn-primary px-3.5 py-1.5 text-xs whitespace-nowrap self-start sm:self-center"
          >
            Toggle Pro in Settings
          </button>
        </div>
      )}

      {/* Main Forecast Chart */}
      <div className="cs-card p-6">
        <ForecastLineChart
          ref={chartRef}
          days={forecast.days}
          shortfalls={forecast.shortfalls}
          safetyBuffer={user.safetyBuffer}
          currencySymbol={user.currencySymbol}
          locale={user.locale}
          lowestBalance={forecast.lowestBalance}
          lowestDate={forecast.lowestDate}
        />
      </div>

      {/* What-If Sliders + Shortfall Windows */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 cs-card p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0F172A]">What-If Scenario Sliders</h2>
            {(cancelledMerchants.length > 0 || incomeDelayDays > 0 || oneTimeMajor > 0) && (
              <button
                type="button"
                onClick={() => {
                  setCancelledMerchants([]);
                  setIncomeDelayDays(0);
                  setOneTimeMajor(0);
                }}
                className="text-xs text-[#0369A1] font-medium hover:underline"
              >
                Reset scenario
              </button>
            )}
          </div>

          {!canUseWhatIf ? (
            <p className="text-sm text-[#64748B]">
              What-If simulation is a Pro feature. Enable Pro in Settings to simulate late client payments or cancelled subscriptions.
            </p>
          ) : (
            <div className="space-y-5">
              <div>
                <div className="flex justify-between text-xs font-medium text-[#334155] mb-1.5">
                  <label htmlFor="delaySlider">Client pays late by</label>
                  <span className="font-money text-[#0369A1]">{incomeDelayDays} days</span>
                </div>
                <input
                  id="delaySlider"
                  type="range"
                  min={0}
                  max={15}
                  value={incomeDelayDays}
                  onChange={(e) => setIncomeDelayDays(Number(e.target.value))}
                  className="w-full accent-[#0284C7]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-medium text-[#334155] mb-1.5">
                  <label htmlFor="oneTimeSlider">Add one-time expense (day 5)</label>
                  <span className="font-money text-[#0369A1]">
                    {fmt(oneTimeMajor * 100)}
                  </span>
                </div>
                <input
                  id="oneTimeSlider"
                  type="range"
                  min={0}
                  max={25000}
                  step={500}
                  value={oneTimeMajor}
                  onChange={(e) => setOneTimeMajor(Number(e.target.value))}
                  className="w-full accent-[#0284C7]"
                />
              </div>

              {subscriptions.length > 0 && (
                <div>
                  <div className="text-xs font-medium text-[#334155] mb-2">
                    Simulate cancelling recurring subscriptions
                  </div>
                  <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {subscriptions.map((sub) => (
                      <label
                        key={sub.id}
                        className="flex items-center justify-between text-sm py-1.5 px-3 rounded-lg border border-[#E2E8F0] hover:bg-[#F7FBFE] cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={cancelledMerchants.includes(sub.merchant)}
                            onChange={() => toggleSub(sub.merchant)}
                          />
                          <span>{sub.merchant}</span>
                        </span>
                        <span className="font-money text-xs text-[#64748B]">{fmt(sub.amount)}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Shortfall Windows & Drivers */}
        <div className="lg:col-span-6 cs-card p-6">
          <h2 className="text-base font-bold text-[#0F172A] mb-4">Detected Shortfall Windows</h2>
          {forecast.shortfalls.length === 0 ? (
            <p className="text-sm text-[#64748B]">
              No days drop below your {fmt(user.safetyBuffer)} safety buffer under this scenario.
            </p>
          ) : (
            <div className="space-y-4">
              {forecast.shortfalls.map((win, idx) => (
                <div key={idx} className="p-4 rounded-xl bg-[#FEF2F2]/60 border border-[#FECACA]">
                  <div className="flex items-center justify-between text-sm font-semibold text-[#DC2626]">
                    <span>
                      {win.startDate} to {win.endDate}
                    </span>
                    <span className="font-money">Lowest: {fmt(win.lowestBalance)}</span>
                  </div>
                  <div className="mt-2 text-xs text-[#475569]">Top outflow drivers:</div>
                  <ul className="mt-1.5 space-y-1">
                    {win.drivers.map((d) => (
                      <li key={d.label} className="flex justify-between text-xs text-[#0F172A]">
                        <span>{d.label}</span>
                        <span className="font-money">{fmt(d.amount)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Known Client Invoices Override */}
      <div className="cs-card p-6">
        <h2 className="text-base font-bold text-[#0F172A]">Expected Client Invoices (Overrides Estimate)</h2>
        <p className="text-xs text-[#64748B] mt-1">
          When confirmed client invoices are listed, the forecaster uses them instead of statistical income estimates.
        </p>

        <form onSubmit={handleAddIncome} className="mt-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="text"
            required
            placeholder="Client / Retainer name"
            value={sourceName}
            onChange={(e) => setSourceName(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
          />
          <input
            type="text"
            required
            placeholder={`Amount (${user.currencySymbol})`}
            value={expectedAmountStr}
            onChange={(e) => setExpectedAmountStr(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white font-money"
          />
          <input
            type="number"
            min={1}
            max={31}
            required
            placeholder="Expected day (1-31)"
            value={expectedDay}
            onChange={(e) => setExpectedDay(e.target.value)}
            className="rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white font-money"
          />
          <button type="submit" className="cs-btn-primary px-4 py-2 text-sm inline-flex items-center justify-center gap-1.5">
            <Plus className="w-4 h-4" strokeWidth={1.75} />
            Add invoice
          </button>
        </form>

        {incomes.length > 0 && (
          <ul className="mt-4 divide-y divide-[#E2E8F0]">
            {incomes.map((inc) => (
              <li key={inc.id} className="py-2.5 flex items-center justify-between text-sm">
                <div>
                  <span className="font-medium text-[#0F172A]">{inc.sourceName}</span>
                  <span className="text-xs text-[#64748B] ml-2">Expected day {inc.expectedDay} monthly</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-money font-semibold text-[#059669]">
                    {fmt(inc.expectedAmount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteIncome(inc.id)}
                    aria-label={`Remove ${inc.sourceName}`}
                    className="text-[#64748B] hover:text-[#DC2626]"
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="text-xs text-[#64748B] text-center">
        Estimates based on your past activity. Not financial advice.
      </p>
    </div>
  );
}
