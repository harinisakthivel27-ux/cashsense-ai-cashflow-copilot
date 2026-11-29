import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

export const config = {
  appName: process.env.APP_NAME || 'CashSense',
  port: Number.parseInt(process.env.PORT || '3000', 10),
  databasePath: process.env.DATABASE_PATH || './data/cashsense.db',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
  aiEnabledDefault: (process.env.AI_ENABLED ?? 'true').toLowerCase() !== 'false',
  currencySymbol: process.env.CURRENCY_SYMBOL || '₹',
  currencyCode: process.env.CURRENCY_CODE || 'INR',
  locale: process.env.LOCALE || 'en-IN',
  forecastDays: Number.parseInt(process.env.FORECAST_DAYS || '45', 10),
  freeTierForecastDays: Number.parseInt(process.env.FREE_TIER_FORECAST_DAYS || '7', 10),
  safetyBufferMinor: Number.parseInt(process.env.SAFETY_BUFFER_MINOR || '200000', 10),
  incomeEstimateMode: (process.env.INCOME_ESTIMATE_MODE || 'conservative') as
    | 'conservative'
    | 'average'
    | 'optimistic',
  sessionSecret: process.env.SESSION_SECRET || EPHEMERAL_SECRET,
  isProduction: process.env.NODE_ENV === 'production',
};
