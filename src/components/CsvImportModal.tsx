import { useState } from 'react';
import { Upload, X } from 'lucide-react';
import { formatMoney } from '../../shared/money.ts';
import { apiFetch } from '../lib/api.ts';

interface ColumnMapping {
  dateColumn: string;
  descriptionColumn: string;
  amountColumn?: string;
  debitColumn?: string;
  creditColumn?: string;
}

interface PreviewResponse {
  needsMapping: boolean;
  headers: string[];
  sampleRows?: Record<string, string>[];
  mapping?: ColumnMapping;
  newCount?: number;
  duplicateCount?: number;
  invalidCount?: number;
  rows?: Array<{
    date: string;
    rawDescription: string;
    amount: number;
    isDuplicate: boolean;
  }>;
}

export function CsvImportModal({
  isOpen,
  onClose,
  onImported,
  currencySymbol,
  locale,
}: {
  isOpen: boolean;
  onClose: () => void;
  onImported: (summary: string) => void;
  currencySymbol: string;
  locale: string;
}) {
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({
    dateColumn: '',
    descriptionColumn: '',
    amountColumn: '',
    debitColumn: '',
    creditColumn: '',
  });
  const [amountMode, setAmountMode] = useState<'single' | 'split'>('single');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const reset = () => {
    setCsvText('');
    setFileName('');
    setPreview(null);
    setError('');
  };

  const handlePreview = async (text: string, customMapping?: ColumnMapping) => {
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<PreviewResponse>('/api/import/preview', {
        method: 'POST',
        body: JSON.stringify({ csvText: text, mapping: customMapping }),
      });
      setPreview(res);
      if (res.mapping) {
        setMapping(res.mapping);
      } else if (res.headers.length >= 3) {
        setMapping({
          dateColumn: res.headers[0],
          descriptionColumn: res.headers[1],
          amountColumn: res.headers[2],
          debitColumn: res.headers[2],
          creditColumn: res.headers[3] ?? res.headers[2],
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse CSV.');
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') && file.type !== 'text/csv') {
      setError('Please select a .csv file.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('File exceeds the 2 MB maximum size.');
      return;
    }
    const text = await file.text();
    setFileName(file.name);
    setCsvText(text);
    await handlePreview(text);
  };

  const handleLoadSampleCsv = async () => {
    setError('');
    const res = await fetch('/sample_bank.csv');
    const text = await res.text();
    setFileName('sample_bank.csv');
    setCsvText(text);
    await handlePreview(text);
  };

  const handleApplyMapping = async () => {
    const chosen: ColumnMapping =
      amountMode === 'single'
        ? {
            dateColumn: mapping.dateColumn,
            descriptionColumn: mapping.descriptionColumn,
            amountColumn: mapping.amountColumn,
          }
        : {
            dateColumn: mapping.dateColumn,
            descriptionColumn: mapping.descriptionColumn,
            debitColumn: mapping.debitColumn,
            creditColumn: mapping.creditColumn,
          };
    await handlePreview(csvText, chosen);
  };

  const handleCommit = async () => {
    if (!preview?.mapping) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ inserted: number; skippedDuplicates: number }>('/api/import/commit', {
        method: 'POST',
        body: JSON.stringify({ csvText, mapping: preview.mapping }),
      });
      reset();
      onImported(`Imported ${res.inserted} new transactions (${res.skippedDuplicates} duplicates skipped).`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import transactions.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import bank CSV"
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
    >
      <div className="cs-card w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6">
        <div className="flex items-center justify-between pb-4 border-b border-[#E2E8F0]">
          <div>
            <h2 className="text-lg font-bold text-[#0F172A]">Import bank statement (CSV)</h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Parsed in memory · Max 2 MB · Automatic duplicate detection
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              reset();
              onClose();
            }}
            aria-label="Close modal"
            className="p-2 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#F0F9FF]"
          >
            <X className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-[#DC2626]">
            {error}
          </div>
        )}

        {!preview && (
          <div className="mt-5 space-y-4">
            <label className="flex flex-col items-center justify-center border-2 border-dashed border-[#BAE6FD] rounded-xl bg-[#F0F9FF]/60 p-8 cursor-pointer hover:bg-[#F0F9FF] transition-colors">
              <Upload className="w-7 h-7 text-[#0284C7] mb-2" strokeWidth={1.75} />
              <span className="text-sm font-semibold text-[#0F172A]">
                {fileName || 'Choose a bank CSV file'}
              </span>
              <span className="text-xs text-[#64748B] mt-1">
                Supports DD/MM/YYYY, YYYY-MM-DD, and DD-MMM-YYYY dates
              </span>
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
              />
            </label>

            <div className="flex items-center justify-between pt-2 text-xs text-[#64748B]">
              <span>Want to test the importer without your own bank export?</span>
              <div className="flex items-center gap-3">
                <a
                  href="/sample_bank.csv"
                  download="sample_bank.csv"
                  className="text-[#0369A1] font-medium hover:underline"
                >
                  Download sample
                </a>
                <button
                  type="button"
                  onClick={handleLoadSampleCsv}
                  className="cs-btn-secondary px-3 py-1.5 text-xs"
                >
                  Preview sample CSV
                </button>
              </div>
            </div>
          </div>
        )}

        {preview && preview.needsMapping && (
          <div className="mt-5 space-y-4">
            <p className="text-sm text-[#0F172A]">
              Map the columns from <span className="font-semibold">{fileName}</span> so CashSense can read dates and amounts.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Date column</label>
                <select
                  value={mapping.dateColumn}
                  onChange={(e) => setMapping({ ...mapping, dateColumn: e.target.value })}
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
                >
                  {preview.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Description column</label>
                <select
                  value={mapping.descriptionColumn}
                  onChange={(e) => setMapping({ ...mapping, descriptionColumn: e.target.value })}
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
                >
                  {preview.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-4 text-xs">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={amountMode === 'single'}
                  onChange={() => setAmountMode('single')}
                />
                Single signed Amount column
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={amountMode === 'split'}
                  onChange={() => setAmountMode('split')}
                />
                Separate Debit & Credit columns
              </label>
            </div>

            {amountMode === 'single' ? (
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Amount column</label>
                <select
                  value={mapping.amountColumn}
                  onChange={(e) => setMapping({ ...mapping, amountColumn: e.target.value })}
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
                >
                  {preview.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Debit column</label>
                  <select
                    value={mapping.debitColumn}
                    onChange={(e) => setMapping({ ...mapping, debitColumn: e.target.value })}
                    className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
                  >
                    {preview.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">Credit column</label>
                  <select
                    value={mapping.creditColumn}
                    onChange={(e) => setMapping({ ...mapping, creditColumn: e.target.value })}
                    className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
                  >
                    {preview.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={reset} className="cs-btn-secondary px-4 py-2 text-sm">
                Back
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={handleApplyMapping}
                className="cs-btn-primary px-4 py-2 text-sm"
              >
                {loading ? 'Checking...' : 'Preview rows'}
              </button>
            </div>
          </div>
        )}

        {preview && !preview.needsMapping && (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl bg-[#F0F9FF] border border-[#BAE6FD] px-4 py-3 text-sm text-[#0369A1] font-medium">
              {preview.newCount ?? 0} new · {preview.duplicateCount ?? 0} duplicates skipped ·{' '}
              {preview.invalidCount ?? 0} invalid rows ignored
            </div>

            <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Date</th>
                    <th className="py-2.5 px-3 font-medium">Description</th>
                    <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                    <th className="py-2.5 px-3 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {(preview.rows ?? []).slice(0, 8).map((r, idx) => (
                    <tr key={idx} className={r.isDuplicate ? 'opacity-50' : ''}>
                      <td className="py-2 px-3 tabular-nums whitespace-nowrap">{r.date}</td>
                      <td className="py-2 px-3 truncate max-w-[240px]">{r.rawDescription}</td>
                      <td
                        className={`py-2 px-3 text-right font-money ${
                          r.amount > 0 ? 'text-[#059669]' : 'text-[#0F172A]'
                        }`}
                      >
                        {formatMoney(r.amount, currencySymbol, locale, { showPlus: true })}
                      </td>
                      <td className="py-2 px-3 text-right text-[#64748B]">
                        {r.isDuplicate ? 'Duplicate' : 'New'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button type="button" onClick={reset} className="text-sm text-[#64748B] hover:text-[#0F172A]">
                Choose another file
              </button>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    reset();
                    onClose();
                  }}
                  className="cs-btn-secondary px-4 py-2 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={loading || (preview.newCount ?? 0) === 0}
                  onClick={handleCommit}
                  className="cs-btn-primary px-4 py-2 text-sm disabled:opacity-50"
                >
                  {loading ? 'Importing...' : `Import ${preview.newCount ?? 0} transactions`}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
