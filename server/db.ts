import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.ts';

let dbInstance: DatabaseSync | null = null;

export const SYSTEM_CATEGORIES = [
  { name: 'Client Income', icon: 'briefcase', color: '#059669', isIncome: 1, isEssential: 0 },
  { name: 'Other Income', icon: 'plus-circle', color: '#10B981', isIncome: 1, isEssential: 0 },
  { name: 'Housing', icon: 'home', color: '#0369A1', isIncome: 0, isEssential: 1 },
  { name: 'Utilities', icon: 'zap', color: '#0284C7', isIncome: 0, isEssential: 1 },
  { name: 'Food Delivery', icon: 'utensils', color: '#0EA5E9', isIncome: 0, isEssential: 0 },
  { name: 'Groceries', icon: 'shopping-bag', color: '#38BDF8', isIncome: 0, isEssential: 1 },
  { name: 'Transport', icon: 'car', color: '#7DD3FC', isIncome: 0, isEssential: 1 },
  { name: 'Subscriptions', icon: 'repeat', color: '#075985', isIncome: 0, isEssential: 0 },
  { name: 'Business Tools', icon: 'laptop', color: '#334155', isIncome: 0, isEssential: 1 },
  { name: 'Health & Fitness', icon: 'heart', color: '#475569', isIncome: 0, isEssential: 0 },
  { name: 'Shopping', icon: 'tag', color: '#64748B', isIncome: 0, isEssential: 0 },
  { name: 'Taxes', icon: 'file-text', color: '#1E293B', isIncome: 0, isEssential: 1 },
  { name: 'Transfers', icon: 'arrow-left-right', color: '#94A3B8', isIncome: 0, isEssential: 0 },
  { name: 'Uncategorized', icon: 'help-circle', color: '#CBD5E1', isIncome: 0, isEssential: 0 },
] as const;

export function getDb(customPath?: string): DatabaseSync {
  if (dbInstance && !customPath) {
    return dbInstance;
  }

  const targetPath = customPath ?? config.databasePath;
  if (targetPath !== ':memory:') {
    const dir = path.dirname(path.resolve(targetPath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  seedSystemCategories(db);

  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      currency_symbol TEXT NOT NULL DEFAULT '₹',
      locale TEXT NOT NULL DEFAULT 'en-IN',
      timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
      plan TEXT NOT NULL DEFAULT 'free',
      safety_buffer INTEGER NOT NULL DEFAULT 200000,
      income_estimate_mode TEXT NOT NULL DEFAULT 'conservative',
      tax_reserve_pct INTEGER NOT NULL DEFAULT 0,
      ai_enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'bank',
      opening_balance INTEGER NOT NULL DEFAULT 0,
      current_balance INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT 'tag',
      color TEXT NOT NULL DEFAULT '#0284C7',
      is_income INTEGER NOT NULL DEFAULT 0,
      is_essential INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      amount INTEGER NOT NULL,
      raw_description TEXT NOT NULL,
      merchant TEXT NOT NULL,
      category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      category_source TEXT NOT NULL DEFAULT 'rule',
      is_recurring INTEGER NOT NULL DEFAULT 0,
      import_hash TEXT,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions(user_id, date);
    CREATE INDEX IF NOT EXISTS idx_tx_user_merchant ON transactions(user_id, merchant);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_user_hash
      ON transactions(user_id, import_hash)
      WHERE import_hash IS NOT NULL;

    CREATE TABLE IF NOT EXISTS category_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      pattern TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS merchant_cache (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      merchant TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      source TEXT NOT NULL DEFAULT 'ai',
      UNIQUE(user_id, merchant)
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      merchant TEXT NOT NULL,
      amount INTEGER NOT NULL,
      cadence TEXT NOT NULL,
      last_charge_date TEXT NOT NULL,
      next_expected_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      confidence INTEGER NOT NULL DEFAULT 80,
      price_hike_pct INTEGER NOT NULL DEFAULT 0,
      possibly_forgotten INTEGER NOT NULL DEFAULT 0,
      UNIQUE(user_id, merchant)
    );

    CREATE TABLE IF NOT EXISTS incomes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_name TEXT NOT NULL,
      expected_amount INTEGER NOT NULL,
      expected_day INTEGER NOT NULL,
      is_confirmed INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      target_amount INTEGER NOT NULL,
      saved_amount INTEGER NOT NULL DEFAULT 0,
      deadline TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS nudges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info',
      related_date TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      is_dismissed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS llm_usage_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      operation TEXT NOT NULL,
      model TEXT NOT NULL,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

function seedSystemCategories(db: DatabaseSync): void {
  const existing = db
    .prepare('SELECT COUNT(*) as cnt FROM categories WHERE user_id IS NULL')
    .get() as { cnt: number };

  if (existing.cnt > 0) return;

  const insert = db.prepare(
    'INSERT INTO categories (user_id, name, icon, color, is_income, is_essential) VALUES (NULL, ?, ?, ?, ?, ?)'
  );
  for (const cat of SYSTEM_CATEGORIES) {
    insert.run(cat.name, cat.icon, cat.color, cat.isIncome, cat.isEssential);
  }
}
