import { useEffect, useState, type FormEvent } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { minorToMajorString, parseMoneyToMinor } from '../../shared/money.ts';
import type { AccountRecord, IncomeEstimateMode, PlanTier, UserProfile } from '../../shared/types.ts';
import { apiFetch, getAuthToken } from '../lib/api.ts';

export function SettingsPage({
  user,
  onUserUpdated,
  onAccountDeleted,
  onToast,
}: {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onAccountDeleted: () => void;
  onToast: (text: string) => void;
}) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [currencySymbol, setCurrencySymbol] = useState(user.currencySymbol);
  const [locale, setLocale] = useState(user.locale);
  const [safetyBufferStr, setSafetyBufferStr] = useState(() => minorToMajorString(user.safetyBuffer));
  const [incomeEstimateMode, setIncomeEstimateMode] = useState<IncomeEstimateMode>(user.incomeEstimateMode);
  const [taxReservePct, setTaxReservePct] = useState(user.taxReservePct);
  const [aiEnabled, setAiEnabled] = useState(user.aiEnabled);
  const [plan, setPlan] = useState<PlanTier>(user.plan);
  const [balanceStr, setBalanceStr] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    void (async () => {
      const res = await apiFetch<{ accounts: AccountRecord[] }>('/api/dashboard');
      const primary = res.accounts[0];
      if (primary) {
        setBalanceStr(minorToMajorString(primary.currentBalance));
      }
    })();
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        displayName,
        currencySymbol,
        locale,
        safetyBuffer: parseMoneyToMinor(safetyBufferStr),
        incomeEstimateMode,
        taxReservePct,
        aiEnabled,
        plan,
      };
      if (balanceStr.trim() !== '') {
        payload.accountBalance = parseMoneyToMinor(balanceStr);
      }
      const res = await apiFetch<{ user: UserProfile }>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      onUserUpdated(res.user);
      onToast('Settings saved.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportAll = async () => {
    const token = getAuthToken();
    const res = await fetch('/api/account/export', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cashsense-data-export.json';
    a.click();
    URL.revokeObjectURL(url);
    onToast('Exported all CashSense data.');
  };

  const handleDeleteAccount = async () => {
    await apiFetch('/api/account', { method: 'DELETE' });
    onAccountDeleted();
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-[#0F172A]">Settings & Privacy</h1>
        <p className="text-sm text-[#64748B] mt-0.5">
          Configure forecast assumptions, currency, tax reserve, AI fallback, and data controls
        </p>
      </div>

      <form onSubmit={handleSave} className="cs-card p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="setDisplayName" className="block text-xs font-medium text-[#475569] mb-1">
              Display name
            </label>
            <input
              id="setDisplayName"
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
            />
          </div>

          <div>
            <label htmlFor="setBalance" className="block text-xs font-medium text-[#475569] mb-1">
              Primary bank balance ({currencySymbol})
            </label>
            <input
              id="setBalance"
              type="text"
              value={balanceStr}
              onChange={(e) => setBalanceStr(e.target.value)}
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white font-money"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="setCurrency" className="block text-xs font-medium text-[#475569] mb-1">
              Currency symbol
            </label>
            <select
              id="setCurrency"
              value={currencySymbol}
              onChange={(e) => setCurrencySymbol(e.target.value)}
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
            >
              <option value="₹">₹ (INR)</option>
              <option value="$">$ (USD)</option>
              <option value="€">€ (EUR)</option>
              <option value="£">£ (GBP)</option>
            </select>
          </div>

          <div>
            <label htmlFor="setLocale" className="block text-xs font-medium text-[#475569] mb-1">
              Number grouping
            </label>
            <select
              id="setLocale"
              value={locale}
              onChange={(e) => setLocale(e.target.value)}
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
            >
              <option value="en-IN">Indian (1,00,000)</option>
              <option value="en-US">International (100,000)</option>
            </select>
          </div>

          <div>
            <label htmlFor="setBuffer" className="block text-xs font-medium text-[#475569] mb-1">
              Safety buffer ({currencySymbol})
            </label>
            <input
              id="setBuffer"
              type="text"
              value={safetyBufferStr}
              onChange={(e) => setSafetyBufferStr(e.target.value)}
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white font-money"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="setMode" className="block text-xs font-medium text-[#475569] mb-1">
              Irregular income estimate mode
            </label>
            <select
              id="setMode"
              value={incomeEstimateMode}
              onChange={(e) => setIncomeEstimateMode(e.target.value as IncomeEstimateMode)}
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
            >
              <option value="conservative">Conservative (25th percentile, latest pay day)</option>
              <option value="average">Average (median)</option>
              <option value="optimistic">Optimistic (75th percentile)</option>
            </select>
          </div>

          <div>
            <label htmlFor="setTax" className="block text-xs font-medium text-[#475569] mb-1">
              Tax reserve set-aside ({taxReservePct}%)
            </label>
            <input
              id="setTax"
              type="range"
              min={0}
              max={35}
              value={taxReservePct}
              onChange={(e) => setTaxReservePct(Number(e.target.value))}
              className="w-full mt-2 accent-[#0284C7]"
            />
          </div>
        </div>

        <div className="pt-3 border-t border-[#E2E8F0] space-y-3">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-[#0F172A]">AI categorization & nudge wording</div>
              <div className="text-xs text-[#64748B]">
                When off, CashSense runs 100% deterministically on rules and templates.
              </div>
            </div>
            <input
              type="checkbox"
              checked={aiEnabled}
              onChange={(e) => setAiEnabled(e.target.checked)}
              className="h-4 w-4 accent-[#0284C7]"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="text-sm font-medium text-[#0F172A]">Plan tier (MVP testing toggle)</div>
              <div className="text-xs text-[#64748B]">
                Free = 7-day forecast & 3 nudges/week · Pro = 45-day forecast & What-If sliders.
              </div>
            </div>
            <select
              aria-label="Plan tier"
              value={plan}
              onChange={(e) => setPlan(e.target.value as PlanTier)}
              className="rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-semibold bg-white"
            >
              <option value="free">Free</option>
              <option value="pro">Pro</option>
            </select>
          </label>
        </div>

        <div className="pt-2 flex justify-end">
          <button type="submit" disabled={saving} className="cs-btn-primary px-5 py-2.5 text-sm">
            {saving ? 'Saving...' : 'Save settings'}
          </button>
        </div>
      </form>

      {/* Privacy & Data Controls */}
      <div className="cs-card p-6 space-y-4">
        <h2 className="text-base font-bold text-[#0F172A]">Your Data</h2>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-[#0F172A]">Export my data</div>
            <div className="text-xs text-[#64748B]">
              Download all transactions, subscriptions, goals, rules, and settings as JSON.
            </div>
          </div>
          <button
            type="button"
            onClick={handleExportAll}
            className="cs-btn-secondary px-4 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" strokeWidth={1.75} />
            Export JSON
          </button>
        </div>

        <div className="pt-4 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-[#DC2626]">Delete my account</div>
            <div className="text-xs text-[#64748B]">
              Permanently removes your profile and all financial history from SQLite.
            </div>
          </div>

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="px-4 py-2 text-xs font-semibold rounded-lg border border-[#FECACA] text-[#DC2626] hover:bg-red-50 inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
              Delete account
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="cs-btn-secondary px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteAccount}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#DC2626] text-white hover:bg-red-700"
              >
                Confirm permanent delete
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
