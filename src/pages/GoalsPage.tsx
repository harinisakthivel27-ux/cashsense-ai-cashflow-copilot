import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { formatMoney, parseMoneyToMinor } from '../../shared/money.ts';
import type { GoalRecord, UserProfile } from '../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';

export function GoalsPage({
  user,
  onToast,
}: {
  user: UserProfile;
  onToast: (text: string) => void;
}) {
  const [goals, setGoals] = useState<GoalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [targetStr, setTargetStr] = useState('');
  const [savedStr, setSavedStr] = useState('');
  const [deadline, setDeadline] = useState(() => {
    const dt = new Date(Date.now() + 90 * 86400000);
    return dt.toISOString().slice(0, 10);
  });

  const loadGoals = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ goals: GoalRecord[] }>('/api/goals');
      setGoals(res.goals);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGoals();
  }, [loadGoals]);

  const handleCreateGoal = async (e: FormEvent) => {
    e.preventDefault();
    const targetAmount = parseMoneyToMinor(targetStr);
    const savedAmount = parseMoneyToMinor(savedStr || '0');
    if (!name.trim() || targetAmount <= 0) return;

    await apiFetch('/api/goals', {
      method: 'POST',
      body: JSON.stringify({
        name: name.trim(),
        targetAmount,
        savedAmount,
        deadline,
      }),
    });
    setName('');
    setTargetStr('');
    setSavedStr('');
    await loadGoals();
    onToast('Savings goal created.');
  };

  const handleContribute = async (goal: GoalRecord, addMinor: number) => {
    await apiFetch(`/api/goals/${goal.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ addAmount: addMinor }),
    });
    await loadGoals();
    onToast(`Added ${formatMoney(addMinor, user.currencySymbol, user.locale)} to ${goal.name}.`);
  };

  const handleDelete = async (goal: GoalRecord) => {
    await apiFetch(`/api/goals/${goal.id}`, { method: 'DELETE' });
    await loadGoals();
    onToast(`Removed goal "${goal.name}".`);
  };

  const fmt = (minor: number) => formatMoney(minor, user.currencySymbol, user.locale);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F172A]">Savings Goals</h1>
        <p className="text-sm text-[#64748B] mt-0.5">
          Track runway buffers and tax vaults with suggested weekly contributions
        </p>
      </div>

      {/* Add goal form */}
      <form onSubmit={handleCreateGoal} className="cs-card p-5 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
        <div className="sm:col-span-2">
          <label htmlFor="goalName" className="block text-xs font-medium text-[#475569] mb-1">
            Goal name
          </label>
          <input
            id="goalName"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. 3-Month Runway Buffer"
            className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
          />
        </div>
        <div>
          <label htmlFor="goalTarget" className="block text-xs font-medium text-[#475569] mb-1">
            Target ({user.currencySymbol})
          </label>
          <input
            id="goalTarget"
            type="text"
            required
            value={targetStr}
            onChange={(e) => setTargetStr(e.target.value)}
            placeholder="100000"
            className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white font-money"
          />
        </div>
        <div>
          <label htmlFor="goalDeadline" className="block text-xs font-medium text-[#475569] mb-1">
            Target date
          </label>
          <input
            id="goalDeadline"
            type="date"
            required
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
            className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
          />
        </div>
        <button
          type="submit"
          className="cs-btn-primary px-4 py-2 text-sm inline-flex items-center justify-center gap-1.5"
        >
          <Plus className="w-4 h-4" strokeWidth={1.75} />
          Add goal
        </button>
      </form>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2].map((i) => (
            <div key={i} className="cs-card p-6 h-40 animate-pulse" />
          ))}
        </div>
      ) : goals.length === 0 ? (
        <div className="cs-card p-10 text-center text-sm text-[#64748B]">
          No savings goals yet. Create your first emergency runway or tax vault above.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {goals.map((goal) => {
            const pct = Math.min(100, Math.round((goal.savedAmount / Math.max(1, goal.targetAmount)) * 100));
            return (
              <div key={goal.id} className="cs-card p-6 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-[#0F172A]">{goal.name}</h2>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        Target date: {goal.deadline} · {pct}% funded
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(goal)}
                      aria-label={`Delete ${goal.name}`}
                      className="text-[#64748B] hover:text-[#DC2626]"
                    >
                      <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                    </button>
                  </div>

                  <div className="mt-4 flex items-baseline justify-between font-money text-sm">
                    <span className="font-bold text-[#0369A1]">{fmt(goal.savedAmount)}</span>
                    <span className="text-[#64748B]">of {fmt(goal.targetAmount)}</span>
                  </div>

                  <div className="mt-2 h-2.5 w-full bg-[#E0F2FE] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0284C7] rounded-full transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-[#475569]">
                    Suggested weekly:{' '}
                    <span className="font-semibold font-money text-[#0F172A]">
                      {fmt(goal.suggestedWeeklyAmount)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleContribute(goal, Math.max(100000, goal.suggestedWeeklyAmount))}
                    className="cs-btn-secondary px-3 py-1.5 text-xs"
                  >
                    + Add {fmt(Math.max(100000, goal.suggestedWeeklyAmount))}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
