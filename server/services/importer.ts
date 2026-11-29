import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { parseMoneyToMinor } from '../../shared/money.ts';

export interface ColumnMapping {
  dateColumn: string;
  descriptionColumn: string;
  amountColumn?: string;
  debitColumn?: string;
  creditColumn?: string;
}

export interface ParsedCsvData {
  headers: string[];
  rows: Record<string, string>[];
  detectedMapping: ColumnMapping | null;
}

export interface ImportPreviewRow {
  date: string;
  rawDescription: string;
  amount: number; // signed minor units
  importHash: string;
  isDuplicate: boolean;
}

export interface ImportPreviewResult {
  newCount: number;
  duplicateCount: number;
  invalidCount: number;
  rows: ImportPreviewRow[];
}

/**
 * Parses an RFC-4180 style CSV string strictly in memory (max 2MB).
 */
export function parseCsvText(csvText: string): { headers: string[]; rows: Record<string, string>[] } {
  const lines: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && csvText[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        lines.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) {
      lines.push(row);
    }
  }

  if (lines.length < 2) {
    return { headers: lines[0] ?? [], rows: [] };
  }

  const headers = lines[0].map((h, idx) => h || `Column ${idx + 1}`);
  const rows = lines.slice(1).map((cells) => {
    const obj: Record<string, string> = {};
    for (let i = 0; i < headers.length; i++) {
      obj[headers[i]] = cells[i] ?? '';
    }
    return obj;
  });

  return { headers, rows };
}

export function autoDetectColumns(headers: string[]): ColumnMapping | null {
  const findCol = (patterns: string[]) =>
    headers.find((h) => patterns.some((p) => h.toLowerCase().includes(p)));

  const dateColumn = findCol(['date', 'txn date', 'value dt', 'posted']);
  const descriptionColumn = findCol(['description', 'narration', 'particulars', 'merchant', 'memo', 'details']);
  const amountColumn = findCol(['amount', 'amt', 'value']);
  const debitColumn = findCol(['debit', 'withdrawal', 'dr']);
  const creditColumn = findCol(['credit', 'deposit', 'cr']);

  if (!dateColumn || !descriptionColumn) return null;
  if (!amountColumn && !(debitColumn && creditColumn)) return null;

  return {
    dateColumn,
    descriptionColumn,
    amountColumn: amountColumn || undefined,
    debitColumn: debitColumn || undefined,
    creditColumn: creditColumn || undefined,
  };
}

const MONTHS: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

/**
 * Supports YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, and DD-MMM-YYYY.
 */
export function parseFlexibleDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  const dmySlash = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmySlash) {
    const d = dmySlash[1].padStart(2, '0');
    const m = dmySlash[2].padStart(2, '0');
    const y = dmySlash[3];
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }

  const dMonY = trimmed.match(/^(\d{1,2})[\s-]([A-Za-z]{3})[\s-](\d{4})$/);
  if (dMonY) {
    const d = dMonY[1].padStart(2, '0');
    const m = MONTHS[dMonY[2].toLowerCase()];
    const y = dMonY[3];
    if (m) return `${y}-${m}-${d}`;
  }

  return null;
}

export function computeImportHash(
  userId: number,
  date: string,
  amount: number,
  rawDescription: string
): string {
  return crypto
    .createHash('sha256')
    .update(`${userId}|${date}|${amount}|${rawDescription.trim().toLowerCase()}`)
    .digest('hex');
}

export function previewCsvImport(
  db: DatabaseSync,
  userId: number,
  rows: Record<string, string>[],
  mapping: ColumnMapping
): ImportPreviewResult {
  const existingHashes = new Set(
    (
      db
        .prepare('SELECT import_hash FROM transactions WHERE user_id = ? AND import_hash IS NOT NULL')
        .all(userId) as Array<{ import_hash: string }>
    ).map((r) => r.import_hash)
  );

  const seenInFile = new Set<string>();
  const previewRows: ImportPreviewRow[] = [];
  let newCount = 0;
  let duplicateCount = 0;
  let invalidCount = 0;

  for (const row of rows) {
    const isoDate = parseFlexibleDate(row[mapping.dateColumn] ?? '');
    const rawDescription = (row[mapping.descriptionColumn] ?? '').trim();
    if (!isoDate || !rawDescription) {
      invalidCount += 1;
      continue;
    }

    let amount = 0;
    if (mapping.amountColumn) {
      amount = parseMoneyToMinor(row[mapping.amountColumn] ?? '0');
    } else if (mapping.debitColumn && mapping.creditColumn) {
      const debit = Math.abs(parseMoneyToMinor(row[mapping.debitColumn] ?? '0'));
      const credit = Math.abs(parseMoneyToMinor(row[mapping.creditColumn] ?? '0'));
      amount = credit > 0 ? credit : -debit;
    }

    if (amount === 0) {
      invalidCount += 1;
      continue;
    }

    const importHash = computeImportHash(userId, isoDate, amount, rawDescription);
    const isDuplicate = existingHashes.has(importHash) || seenInFile.has(importHash);
    seenInFile.add(importHash);

    if (isDuplicate) duplicateCount += 1;
    else newCount += 1;

    previewRows.push({
      date: isoDate,
      rawDescription,
      amount,
      importHash,
      isDuplicate,
    });
  }

  return { newCount, duplicateCount, invalidCount, rows: previewRows };
}
