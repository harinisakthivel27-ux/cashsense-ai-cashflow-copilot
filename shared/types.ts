export type PlanTier = 'free' | 'pro';
export type IncomeEstimateMode = 'conservative' | 'average' | 'optimistic';
export type CategorySource = 'rule' | 'ai' | 'user';
export type SubscriptionCadence = 'weekly' | 'monthly' | 'yearly';
export type SubscriptionStatus = 'active' | 'cancelled' | 'ignored';
export type NudgeKind = 'shortfall' | 'subscription' | 'overspend' | 'goal' | 'tax_reserve';
export type NudgeSeverity = 'info' | 'warn' | 'urgent';
export type ForecastConfidence = 'low' | 'medium' | 'high';

export interface UserProfile {
  id: number;
  email: string;
  displayName: string;
  currencySymbol: string;
  locale: string;
  timezone: string;
  plan: PlanTier;
  safetyBuffer: number; // minor units
  incomeEstimateMode: IncomeEstimateMode;
  taxReservePct: number; // integer 0..50
  aiEnabled: boolean;
  createdAt: string;
}

export interface AccountRecord {
  id: number;
  userId: number;
  name: string;
  type: 'bank' | 'wallet' | 'cash' | 'card';
  openingBalance: number;
  currentBalance: number;
}

export interface CategoryRecord {
  id: number;
  userId: number | null;
  name: string;
  icon: string;
  color: string;
  isIncome: boolean;
  isEssential: boolean;
}

export interface TransactionRecord {
  id: number;
  userId: number;
  accountId: number;
  date: string; // YYYY-MM-DD
  amount: number; // signed minor units (income > 0, expense < 0)
  rawDescription: string;
  merchant: string;
  categoryId: number | null;
  categoryName: string;
  categoryColor: string;
  categorySource: CategorySource;
  isRecurring: boolean;
  notes: string;
}

export interface CategoryRuleRecord {
  id: number;
  userId: number;
  pattern: string;
  categoryId: number;
  categoryName: string;
}

export interface SubscriptionRecord {
  id: number;
  userId: number;
  merchant: string;
  amount: number; // positive minor units
  cadence: SubscriptionCadence;
  lastChargeDate: string;
  nextExpectedDate: string;
  status: SubscriptionStatus;
  confidence: number; // 0..100
  priceHikePct: number; // integer %
  possiblyForgotten: boolean;
}

export interface IncomeRecord {
  id: number;
  userId: number;
  sourceName: string;
  expectedAmount: number; // positive minor units
  expectedDay: number; // 1..31
  isConfirmed: boolean;
}

export interface GoalRecord {
  id: number;
  userId: number;
  name: string;
  targetAmount: number;
  savedAmount: number;
  deadline: string; // YYYY-MM-DD
  suggestedWeeklyAmount: number;
}

export interface NudgeRecord {
  id: number;
  userId: number;
  kind: NudgeKind;
  title: string;
  body: string;
  severity: NudgeSeverity;
  relatedDate: string | null;
  isRead: boolean;
  isDismissed: boolean;
  createdAt: string;
}

export interface ForecastDay {
  date: string;
  balance: number; // minor units
  lowConfidence: boolean;
  incomeDelta: number;
  recurringDelta: number;
  variableDelta: number;
}

export interface ShortfallDriver {
  label: string;
  amount: number; // positive minor units outflow
  kind: 'recurring' | 'variable' | 'one_time';
}

export interface ShortfallWindow {
  startDate: string;
  endDate: string;
  lowestDate: string;
  lowestBalance: number;
  shortfallAmount: number; // how far below safetyBuffer (positive minor units)
  drivers: ShortfallDriver[];
}

export interface ForecastScenario {
  cancelledSubscriptionMerchants?: string[];
  incomeDelayDays?: number;
  oneTimeExpenseMinor?: number;
  oneTimeExpenseDayOffset?: number;
}

export interface ForecastResult {
  days: ForecastDay[];
  shortfalls: ShortfallWindow[];
  confidence: ForecastConfidence;
  historyMonths: number;
  currentBalance: number;
  upcomingRecurring14d: number;
  taxReserveAmount: number;
  safeToSpend: number;
  dailyVariableSpend: number;
  expectedMonthlyIncome: number;
  allowedDays: number;
  requestedDays: number;
  lowestBalance: number;
  lowestDate: string;
}
