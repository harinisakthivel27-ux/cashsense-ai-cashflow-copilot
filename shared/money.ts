/**
 * All money values are stored as integer minor units (e.g. paise or cents).
 * Never use floating point arithmetic for monetary sums or balances.
 */

export function formatMoney(
  minorUnits: number,
  currencySymbol = '₹',
  locale = 'en-IN',
  options?: { showPlus?: boolean; compact?: boolean }
): string {
  const safeInt = Math.round(minorUnits);
  const isNegative = safeInt < 0;
  const absMajor = Math.abs(safeInt) / 100;

  let formatted: string;
  if (options?.compact && absMajor >= 100000 && locale === 'en-IN') {
    formatted = `${(absMajor / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  } else if (options?.compact && absMajor >= 1000) {
    formatted = `${(absMajor / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  } else {
    const hasFraction = Math.abs(safeInt) % 100 !== 0;
    try {
      formatted = new Intl.NumberFormat(locale, {
        minimumFractionDigits: hasFraction ? 2 : 0,
        maximumFractionDigits: hasFraction ? 2 : 0,
      }).format(absMajor);
    } catch {
      formatted = absMajor.toFixed(hasFraction ? 2 : 0);
    }
  }

  if (isNegative) {
    return `-${currencySymbol}${formatted}`;
  }
  if (options?.showPlus && safeInt > 0) {
    return `+${currencySymbol}${formatted}`;
  }
  return `${currencySymbol}${formatted}`;
}

/**
 * Converts a user-entered decimal string (e.g. "1,250.50" or "-499") into exact integer minor units
 * using string splitting rather than float multiplication so precision is never lost.
 */
export function parseMoneyToMinor(raw: string | number): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return 0;
    return Math.round(raw * 100);
  }
  const cleaned = raw.trim().replace(/[₹$€£,\s]/g, '');
  if (!cleaned) return 0;

  const negative = cleaned.startsWith('-');
  const unsigned = cleaned.replace(/^[+-]/, '');
  const match = unsigned.match(/^(\d+)(?:\.(\d+))?$/);
  if (!match) return 0;

  const whole = Number.parseInt(match[1], 10);
  const fracRaw = (match[2] ?? '').slice(0, 2).padEnd(2, '0');
  const frac = Number.parseInt(fracRaw || '0', 10);
  const total = whole * 100 + frac;
  return negative ? -total : total;
}

export function minorToMajorString(minorUnits: number): string {
  const safeInt = Math.round(minorUnits);
  const sign = safeInt < 0 ? '-' : '';
  const abs = Math.abs(safeInt);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return frac === 0 ? `${sign}${whole}` : `${sign}${whole}.${String(frac).padStart(2, '0')}`;
}
