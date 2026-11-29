import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Download, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { formatMoney, parseMoneyToMinor } from '../../shared/money.ts';
import type { CategoryRecord, TransactionRecord, UserProfile } from '../../shared/types.ts';
import { apiFetch, getAuthToken } from '../lib/api.ts';

export function TransactionsPage({
  user,
  onOpenImport,
  onToast,
  refreshKey,
}: {
  user: UserProfile;
  onOpenImport: () => void;
  onToast: (text: string, undo?: { label: string; onUndo: () => void }) => void;
  refreshKey: number;
}) {
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkCatId, setBulkCatId] = useState('');
  const [alwaysRulePrompt, setAlwaysRulePrompt] = useState<{
    txId: number;
    merchant: string;
    categoryId: number;
  } | null>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [newDate, setNewDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newDesc, setNewDesc] = useState('');
  const [newType, setNewType] = useState<'expense' | 'income'>('expense');
  const [newAmountStr, setNewAmountStr] = useState('');
  const [newCatId, setNewCatId] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (categoryFilter) params.set('categoryId', categoryFilter);
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);

      const [txRes, catRes] = await Promise.all([
        apiFetch<{ transactions: TransactionRecord[] }>(`/api/transactions?${params.toString()}`),
        apiFetch<{ categories: CategoryRecord[] }>('/api/categories'),
      ]);
      setTransactions(txRes.transactions);
      setCategories(catRes.categories);
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, fromDate, toDate]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  // Keyboard shortcuts: '/' focuses search, 'n' opens Add Transaction
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT';
      if (isTyping) return;
      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setShowAddModal(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleCategoryChange = async (tx: TransactionRecord, nextCatId: number) => {
    const res = await apiFetch<{ ok: boolean; previousCategoryId: number | null }>(
      `/api/transactions/${tx.id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ categoryId: nextCatId }),
      }
    );
    await loadData();
    setAlwaysRulePrompt({ txId: tx.id, merchant: tx.merchant, categoryId: nextCatId });

    onToast(`Updated ${tx.merchant} category.`, {
      label: 'Undo',
      onUndo: async () => {
        if (res.previousCategoryId) {
          await apiFetch(`/api/transactions/${tx.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ categoryId: res.previousCategoryId }),
          });
          await loadData();
        }
      },
    });
  };

  const handleCreateRuleForMerchant = async () => {
    if (!alwaysRulePrompt) return;
    await apiFetch(`/api/transactions/${alwaysRulePrompt.txId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        categoryId: alwaysRulePrompt.categoryId,
        createRule: true,
      }),
    });
    const merchant = alwaysRulePrompt.merchant;
    setAlwaysRulePrompt(null);
    await loadData();
    onToast(`Saved rule: always categorize "${merchant}" automatically.`);
  };

  const handleBulkRecategorize = async () => {
    if (selectedIds.length === 0 || !bulkCatId) return;
    await apiFetch('/api/transactions/bulk-recategorize', {
      method: 'POST',
      body: JSON.stringify({ ids: selectedIds, categoryId: Number(bulkCatId) }),
    });
    const count = selectedIds.length;
    setSelectedIds([]);
    setBulkCatId('');
    await loadData();
    onToast(`Recategorized ${count} transaction(s).`);
  };

  const handleDelete = async (tx: TransactionRecord) => {
    await apiFetch(`/api/transactions/${tx.id}`, { method: 'DELETE' });
    await loadData();
    onToast(`Deleted "${tx.merchant}".`, {
      label: 'Undo',
      onUndo: async () => {
        await apiFetch('/api/transactions', {
          method: 'POST',
          body: JSON.stringify({
            date: tx.date,
            amount: tx.amount,
            rawDescription: tx.rawDescription,
            categoryId: tx.categoryId,
            notes: tx.notes,
          }),
        });
        await loadData();
      },
    });
  };

  const handleAddTransaction = async (e: FormEvent) => {
    e.preventDefault();
    const minor = Math.abs(parseMoneyToMinor(newAmountStr));
    if (minor <= 0 || !newDesc.trim()) return;
    setSubmitting(true);
    try {
      const signed = newType === 'expense' ? -minor : minor;
      await apiFetch('/api/transactions', {
        method: 'POST',
        body: JSON.stringify({
          date: newDate,
          amount: signed,
          rawDescription: newDesc.trim(),
          categoryId: newCatId ? Number(newCatId) : undefined,
          notes: newNotes.trim(),
        }),
      });
      setShowAddModal(false);
      setNewDesc('');
      setNewAmountStr('');
      setNewNotes('');
      await loadData();
      onToast('Transaction added.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportCsv = async () => {
    const token = getAuthToken();
    const res = await fetch('/api/transactions/export.csv', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cashsense-transactions.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const allSelected = transactions.length > 0 && selectedIds.length === transactions.length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A]">Transactions</h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            Press <kbd className="px-1.5 py-0.5 bg-white border border-[#E2E8F0] rounded text-[11px]">/</kbd> to search ·{' '}
            <kbd className="px-1.5 py-0.5 bg-white border border-[#E2E8F0] rounded text-[11px]">n</kbd> to add
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportCsv}
            className="cs-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
            Export CSV
          </button>
          <button
            type="button"
            onClick={onOpenImport}
            className="cs-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" strokeWidth={1.75} />
            Import CSV
          </button>
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="cs-btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" strokeWidth={1.75} />
            Add transaction
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="cs-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-2.5" strokeWidth={1.75} />
          <input
            ref={searchInputRef}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search merchant or notes..."
            aria-label="Search transactions"
            className="w-full rounded-lg border border-[#E2E8F0] pl-9 pr-3 py-2 text-sm bg-white"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter by category"
          className="rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          aria-label="From date"
          className="rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
        />

        <input
          type="date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          aria-label="To date"
          className="rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
        />
      </div>

      {/* Inline "Always do this for merchant" rule prompt */}
      {alwaysRulePrompt && (
        <div className="rounded-xl bg-[#F0F9FF] border border-[#BAE6FD] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="text-[#0369A1]">
            Always apply this category to future <span className="font-semibold">{alwaysRulePrompt.merchant}</span> charges?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCreateRuleForMerchant}
              className="cs-btn-primary px-3 py-1.5 text-xs"
            >
              Save rule
            </button>
            <button
              type="button"
              onClick={() => setAlwaysRulePrompt(null)}
              className="text-xs text-[#64748B] hover:text-[#0F172A] px-2 py-1"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Bulk recategorize toolbar */}
      {selectedIds.length > 0 && (
        <div className="cs-card px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-[#BAE6FD]">
          <span className="text-sm font-medium text-[#0369A1]">
            {selectedIds.length} selected
          </span>
          <div className="flex items-center gap-2">
            <select
              value={bulkCatId}
              onChange={(e) => setBulkCatId(e.target.value)}
              aria-label="Bulk target category"
              className="rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs bg-white"
            >
              <option value="">Choose category...</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!bulkCatId}
              onClick={handleBulkRecategorize}
              className="cs-btn-primary px-3 py-1.5 text-xs disabled:opacity-50"
            >
              Apply to selected
            </button>
          </div>
        </div>
      )}

      {/* Transactions Table */}
      <div className="cs-card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-9 bg-[#F0F9FF] rounded animate-pulse" />
            ))}
          </div>
        ) : transactions.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-[#64748B]">No transactions match your current filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs text-[#64748B]">
                <tr>
                  <th className="py-3 px-4 w-9">
                    <input
                      type="checkbox"
                      aria-label="Select all transactions"
                      checked={allSelected}
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? transactions.map((t) => t.id) : [])
                      }
                    />
                  </th>
                  <th className="py-3 px-3 font-medium">Date</th>
                  <th className="py-3 px-3 font-medium">Merchant</th>
                  <th className="py-3 px-3 font-medium">Category</th>
                  <th className="py-3 px-3 font-medium text-right">Amount</th>
                  <th className="py-3 px-4 w-10 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {transactions.map((tx) => {
                  const checked = selectedIds.includes(tx.id);
                  return (
                    <tr key={tx.id} className="hover:bg-[#F7FBFE] transition-colors">
                      <td className="py-2.5 px-4">
                        <input
                          type="checkbox"
                          aria-label={`Select ${tx.merchant}`}
                          checked={checked}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked ? [...prev, tx.id] : prev.filter((id) => id !== tx.id)
                            )
                          }
                        />
                      </td>
                      <td className="py-2.5 px-3 text-xs text-[#64748B] tabular-nums whitespace-nowrap">
                        {tx.date}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-[#0F172A]">{tx.merchant}</div>
                        <div className="text-xs text-[#64748B] truncate max-w-[260px]">
                          {tx.rawDescription}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2">
                          <select
                            aria-label={`Category for ${tx.merchant}`}
                            value={tx.categoryId ?? ''}
                            onChange={(e) => handleCategoryChange(tx, Number(e.target.value))}
                            className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs text-[#0F172A]"
                          >
                            {categories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                          <span className="text-[11px] text-[#94A3B8]">{tx.categorySource}</span>
                        </div>
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-money whitespace-nowrap ${
                          tx.amount > 0 ? 'text-[#059669] font-semibold' : 'text-[#0F172A]'
                        }`}
                      >
                        {formatMoney(tx.amount, user.currencySymbol, user.locale, { showPlus: true })}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDelete(tx)}
                          aria-label={`Delete ${tx.merchant}`}
                          className="p-1.5 text-[#64748B] hover:text-[#DC2626] rounded-lg transition-colors"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Transaction Modal */}
      {showAddModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add transaction"
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="cs-card w-full max-w-md p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <h2 className="text-lg font-bold text-[#0F172A]">Add manual transaction</h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close modal"
                className="p-1.5 text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="w-5 h-5" strokeWidth={1.75} />
              </button>
            </div>

            <form onSubmit={handleAddTransaction} className="mt-4 space-y-4">
              <div className="flex p-1 bg-[#F0F9FF] rounded-lg border border-[#E0F2FE]">
                <button
                  type="button"
                  onClick={() => setNewType('expense')}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md ${
                    newType === 'expense' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#64748B]'
                  }`}
                >
                  Expense
                </button>
                <button
                  type="button"
                  onClick={() => setNewType('income')}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md ${
                    newType === 'income' ? 'bg-white text-[#059669] shadow-sm' : 'text-[#64748B]'
                  }`}
                >
                  Income
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="txDate" className="block text-xs font-medium text-[#475569] mb-1">
                    Date
                  </label>
                  <input
                    id="txDate"
                    type="date"
                    required
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                    className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="txAmount" className="block text-xs font-medium text-[#475569] mb-1">
                    Amount ({user.currencySymbol})
                  </label>
                  <input
                    id="txAmount"
                    type="text"
                    required
                    value={newAmountStr}
                    onChange={(e) => setNewAmountStr(e.target.value)}
                    placeholder="1250"
                    className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white font-money"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="txDesc" className="block text-xs font-medium text-[#475569] mb-1">
                  Description / Merchant
                </label>
                <input
                  id="txDesc"
                  type="text"
                  required
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="e.g. Figma subscription or Client retainer"
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
                />
              </div>

              <div>
                <label htmlFor="txCat" className="block text-xs font-medium text-[#475569] mb-1">
                  Category (optional — auto-detected if blank)
                </label>
                <select
                  id="txCat"
                  value={newCatId}
                  onChange={(e) => setNewCatId(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
                >
                  <option value="">Auto-categorize</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="txNotes" className="block text-xs font-medium text-[#475569] mb-1">
                  Notes
                </label>
                <input
                  id="txNotes"
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Optional context"
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="cs-btn-secondary px-4 py-2 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="cs-btn-primary px-4 py-2 text-sm"
                >
                  {submitting ? 'Saving...' : 'Save transaction'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
