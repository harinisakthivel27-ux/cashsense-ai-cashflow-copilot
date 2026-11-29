# AGENTS.md: CashSense (AI Cash-Flow Copilot for Freelancers)

> Drop this file in the project root. Works as `AGENTS.md` (Codex, Cursor, Copilot, etc.) or rename/copy to `CLAUDE.md` for Claude Code.
> "CashSense" is a working name. Change it in `config.py` (`APP_NAME`) and nowhere else.

---

## 1. Mission

Build a web app that tells freelancers and gig workers **where their money leaks and where it will run short**, before it happens, and then tells them what to do about it.

This is **not** a budgeting spreadsheet with a nicer skin. It is a tool that acts:

1. **Categorizes** transactions automatically (AI + rules).
2. **Finds** forgotten subscriptions and recurring charges.
3. **Predicts** cash-flow gaps for the next 30-60 days, even with irregular income.
4. **Nudges** proactively with a concrete cause and a concrete fix (e.g. "You'll be ₹6,000 short on the 28th. Your 3 subscriptions + rent land before your usual client payment on the 30th. Move the gym renewal or invoice Client B early.").

**Target user:** freelancers, small-business owners, anyone with variable income who dreads opening their bank app.

**Business model:** freemium. Free = tracking + categorization. Paid = forecasting, proactive nudges, automated savings suggestions. Build the paywall hooks (see §9) but do **not** integrate real payments in the MVP.

---

## 2. Agent Working Rules (read first)

The developer is a **beginner in real coding** who is building toward a Python full-stack + LLM-API career. So:

1. **Small steps.** Implement one milestone at a time (§12). After each, stop and summarize: what changed, which files, how to run and test it.
2. **Explain as you go.** Add short comments above any non-obvious logic (the *why*, not the *what*). Keep functions under ~30 lines. No clever one-liners.
3. **Simple over smart.** Prefer plain Flask, plain SQL via SQLAlchemy, plain HTML/CSS/JS. No frameworks the developer would have to learn on top (no React, no Tailwind build step, no Docker in the MVP).
4. **Never break the run command.** After every change, `python run.py` must still start the app. If you can't verify, say so.
5. **Ask before** adding a new dependency, changing the database schema, or deleting files. Otherwise proceed.
6. **No placeholder magic.** No fake "TODO: implement" stubs presented as finished. If something is deferred, list it under "Known gaps" in your summary.
7. **Tell the truth about limits.** Forecasts are estimates. Never present them as guarantees in UI copy or code comments.

---

## 3. Tech Stack (fixed, don't substitute)

| Layer | Choice | Why |
|---|---|---|
| Backend | **Python 3.11+ with Flask** | Small, readable, beginner-friendly |
| DB | **SQLite** via **Flask-SQLAlchemy** | Zero setup; swap to Postgres later by changing one URL |
| Migrations | **Flask-Migrate** | Safe schema changes |
| Auth | **Flask-Login** + `werkzeug.security` password hashing | Simple, secure enough for MVP |
| Forms/CSRF | **Flask-WTF** | CSRF protection for free |
| Frontend | **Jinja2 HTML templates + vanilla CSS + vanilla JS** | No build step |
| Charts | **Chart.js** from `https://cdnjs.cloudflare.com` (pin a version) | Easy line/bar/doughnut charts |
| AI | **Anthropic Python SDK** (`anthropic`) | Categorization + nudge wording |
| Data | **pandas** only for CSV import and forecast math | Keep usage minimal |
| Tests | **pytest** | Simple |
| Config | **python-dotenv** | `.env` for secrets |

**Rule:** the LLM never does arithmetic. Numbers (balances, totals, forecasts) are computed in plain Python. The LLM only (a) assigns categories and (b) phrases explanations of numbers already computed.

---

## 4. Project Structure

```
cashsense/
├── AGENTS.md
├── README.md                  # setup + run instructions (keep updated)
├── requirements.txt
├── .env.example               # never commit .env
├── .gitignore
├── config.py                  # all settings in one place
├── run.py                     # entry point: python run.py
├── app/
│   ├── __init__.py            # create_app(), extensions
│   ├── models.py              # User, Account, Transaction, Category, Subscription, Goal, Nudge
│   ├── auth/                  # routes.py, forms.py
│   ├── main/                  # dashboard + page routes
│   ├── api/                   # JSON endpoints used by frontend JS
│   ├── services/
│   │   ├── categorizer.py     # rules first, LLM fallback
│   │   ├── subscriptions.py   # recurring-charge detection
│   │   ├── forecast.py        # cash-flow projection (pure Python)
│   │   ├── nudges.py          # turns forecast results into nudges
│   │   ├── importer.py        # CSV parsing + de-duplication
│   │   └── llm.py             # the ONLY file that talks to Anthropic
│   ├── templates/             # base.html + one template per page
│   └── static/
│       ├── css/theme.css      # design tokens + components
│       ├── css/pages.css
│       └── js/                # app.js, charts.js, transactions.js
├── seed/
│   ├── demo_data.py           # generates realistic freelancer demo data
│   └── sample_bank.csv
└── tests/
    ├── test_categorizer.py
    ├── test_subscriptions.py
    └── test_forecast.py
```

---

## 5. Commands

```bash
python -m venv venv && source venv/bin/activate   # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                               # then fill in values
flask db init && flask db migrate -m "init" && flask db upgrade
python seed/demo_data.py                           # loads demo user + 6 months of data
python run.py                                      # http://127.0.0.1:5000
pytest -q                                          # run tests
```

Demo login (seeded): `demo@cashsense.app` / `demo1234`. **Dev only.** Seeder must refuse to run when `FLASK_ENV=production`.

---

## 6. Configuration (`config.py` + `.env`)

Everything customizable lives here so the developer never edits logic to change behavior.

```
SECRET_KEY=change-me
DATABASE_URL=sqlite:///cashsense.db
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=claude-sonnet-5-5       # categorization + nudge wording
AI_ENABLED=true                         # false = rules-only mode, app still fully works
CURRENCY_SYMBOL=₹                       # ₹ default; user-changeable in Settings
CURRENCY_CODE=INR
LOCALE=en-IN                            # number formatting (lakh/crore grouping for en-IN)
APP_NAME=CashSense
FORECAST_DAYS=45
SAFETY_BUFFER=2000                      # warn when projected balance drops below this
INCOME_ESTIMATE_MODE=conservative       # conservative | average | optimistic
FREE_TIER_FORECAST_DAYS=7               # paywall hook
```

**Currency note:** the product pitch uses `$`; this build defaults to `₹`. All money is stored as **integer minor units** (paise/cents) and formatted only at display time through one helper, `format_money()`. Never use floats for money.

---

## 7. Data Model (SQLAlchemy)

- **User**: id, email (unique), password_hash, display_name, currency_symbol, timezone, plan (`free`|`pro`), safety_buffer, created_at
- **Account**: id, user_id, name, type (`bank`|`wallet`|`cash`|`card`), opening_balance, current_balance
- **Category**: id, user_id (nullable = system default), name, icon, color, is_income, is_essential
- **Transaction**: id, user_id, account_id, date, amount (signed integer; income > 0, expense < 0), raw_description, merchant (normalized), category_id, category_source (`rule`|`ai`|`user`), is_recurring, import_hash (unique per user, prevents duplicate imports), notes
- **CategoryRule**: id, user_id, pattern (lowercase substring), category_id. Created when the user corrects a category ("always do this for 'swiggy'").
- **Subscription**: id, user_id, merchant, amount, cadence (`weekly`|`monthly`|`yearly`), last_charge_date, next_expected_date, status (`active`|`cancelled`|`ignored`), confidence
- **Income**: id, user_id, source_name (client), expected_amount, expected_day, is_confirmed. Optional manual entry for known client payments.
- **Goal**: id, user_id, name, target_amount, saved_amount, deadline
- **Nudge**: id, user_id, kind (`shortfall`|`subscription`|`overspend`|`goal`|`tax_reserve`), title, body, severity (`info`|`warn`|`urgent`), related_date, is_read, is_dismissed, created_at

Index `Transaction(user_id, date)` and `Transaction(user_id, merchant)`.

---

## 8. Core Services: Behavior Spec

### 8.1 Categorizer (`categorizer.py`)
Order of operations, stop at first hit:
1. **User rules** (`CategoryRule`) → `category_source="user"`.
2. **Built-in keyword rules** (a dict in the file: `swiggy|zomato → Food Delivery`, `uber|ola|rapido → Transport`, `netflix|spotify|prime → Subscriptions`, `rent → Housing`, etc.) → `"rule"`.
3. **LLM fallback** via `llm.categorize_batch()`: send up to 25 unknown merchants per call, require a **JSON-only** response mapping merchant → category from the allowed list. Validate output; any invalid category → `Uncategorized`. → `"ai"`.
4. If `AI_ENABLED=false` or the call fails → `Uncategorized`. Never crash the import.

Cache merchant → category so the same merchant is never sent to the LLM twice.

### 8.2 Subscription detector (`subscriptions.py`)
A merchant is a recurring charge if it has **≥3 charges** with intervals within ±3 days of 7, 30, or 365, and amounts within ±10% of each other. Compute `next_expected_date` and a `confidence` score. Surface "possibly forgotten" when the user has had **no other activity with that merchant** or the amount rose recently (price-hike alert).

### 8.3 Forecaster (`forecast.py`), **pure Python, fully unit-tested**
Project the daily balance for `FORECAST_DAYS`:

```
projected_balance[day] = current_balance
    + expected_income landing on/before day
    - known_recurring (subscriptions, rent, EMIs) due on/before day
    - variable_spend (trailing 60-day avg daily non-recurring spend × days elapsed)
```

Irregular income handling:
- `conservative`: use the **25th percentile** of the last 6 months' monthly income, and place payments at the **latest** historically observed day.
- `average`: median.
- `optimistic`: 75th percentile.
- Manually entered `Income` rows (known invoices) override estimates for those dates.

Output: list of `{date, balance, low_confidence}` + a list of **shortfall windows** (consecutive days below `SAFETY_BUFFER` or below 0) with the **top 3 drivers** (largest outflows inside the window). Return a confidence label (`low`/`medium`/`high`) based on months of history (<2 months = low).

### 8.3b Tax reserve helper
Optional setting: "Set aside X% of every income for tax." Show a running "safe to spend" number = balance − upcoming recurring − tax reserve. Default off.

### 8.4 Nudge engine (`nudges.py`)
Runs after every import and once daily (simple `flask run-nudges` CLI command; no scheduler needed in MVP). Creates nudges from forecast/subscription/overspend results. For wording, pass the **already computed facts** to `llm.write_nudge(facts)` and get back a 1-2 sentence plain-language message. If AI is off, use string templates. Deduplicate: no identical nudge twice in 7 days.

Nudge format: **what + when + why + one action.**
> "You may be ₹6,000 short around the 28th. Rent and 3 subscriptions land before your usual payment. Try moving the gym renewal, or send Client B's invoice early."

### 8.5 CSV importer (`importer.py`)
- Accept CSV upload. Auto-detect columns (date, description, debit/credit or single amount). Provide a **column-mapping screen** if auto-detect fails.
- Handle date formats `DD/MM/YYYY`, `YYYY-MM-DD`, `DD-MMM-YYYY`.
- De-duplicate via `import_hash = sha256(user_id + date + amount + raw_description)`.
- Show a preview ("42 new, 3 duplicates skipped") before committing.
- Max file size 2 MB. Reject non-CSV.

### 8.6 LLM wrapper (`llm.py`)
- Single place that imports `anthropic`. Reads key/model from config.
- Timeouts (15 s), 1 retry, and a clear exception class `LLMUnavailable` that callers catch.
- JSON-mode prompts: system prompt says "Respond with JSON only, no prose, no code fences". Strip fences defensively before `json.loads`.
- **Privacy:** send only merchant strings and computed facts. Never send names, emails, account numbers, or full descriptions with personal info. Mask digits sequences longer than 4 before sending.
- Log token usage per call (to a table or log file) so cost is visible.

---

## 9. Pages & Features (MVP)

| Page | What it does |
|---|---|
| **Landing** `/` | One-screen pitch, "Try demo" + "Sign up" buttons |
| **Auth** `/login`, `/register` | Email + password, CSRF, friendly errors |
| **Dashboard** `/dashboard` | Balance, "safe to spend", next shortfall card, top 3 nudges, spending doughnut, income vs expense bars |
| **Transactions** `/transactions` | Table with search, date range, category filter, inline category edit (creates a `CategoryRule` option), add manual transaction, CSV import button, **bulk select → recategorize** |
| **Subscriptions** `/subscriptions` | List of detected recurring charges, monthly + yearly total, mark Cancelled/Ignore, "forgotten" badge |
| **Forecast** `/forecast` | Line chart of projected balance, shaded shortfall windows, what-if sliders (see below) |
| **Goals** `/goals` | Savings goals with progress bars and suggested weekly amount |
| **Settings** `/settings` | Currency, safety buffer, income estimate mode, tax reserve %, AI on/off, export data, delete account |

**What-if sliders (Forecast page):** "Cancel subscription X", "Client pays 5 days late", "Add one-time expense ₹Y". Recomputed client-side or via `/api/forecast?scenario=...`. This is the feature that makes it feel like a tool that acts.

**Paywall hooks:** a function `require_plan('pro')` decorator + a `plan_allows(feature)` helper. Free tier: tracking, categorization, 7-day forecast, 3 nudges/week. Pro: full forecast, what-if, unlimited nudges, goals automation. For MVP, a Settings toggle flips plan for testing. **No payment integration.**

### Quality-of-life extras (build after core works)
- **Dark mode off by default**; skip. Theme is white + sky blue only (see §10).
- Keyboard shortcut `/` focuses search; `n` opens "add transaction".
- "Undo" toast after recategorize/delete (5-second window).
- Empty states with one clear next action ("Import your first CSV or load demo data").
- Weekly summary page (`/weekly`), printable.
- Export transactions to CSV; export forecast as PNG (Chart.js `toBase64Image`).
- Loading skeletons on dashboard cards; no blank flashes.
- Flash messages auto-dismiss after 4 s.

---

## 10. UI Design System: **White + Sky Blue**

Simple, clean, calm. Lots of white space. Rounded corners. One accent family.

### Tokens (`static/css/theme.css`)
```css
:root {
  --white:        #FFFFFF;
  --bg:           #F7FBFE;   /* page background, barely-blue white */
  --sky-50:       #F0F9FF;
  --sky-100:      #E0F2FE;
  --sky-200:      #BAE6FD;
  --sky-400:      #38BDF8;   /* highlights, chart line */
  --sky-600:      #0284C7;   /* primary buttons */
  --sky-700:      #0369A1;   /* links, text on light backgrounds */
  --ink:          #0F172A;   /* main text */
  --muted:        #64748B;   /* secondary text */
  --border:       #E2E8F0;
  --success:      #059669;
  --warn:         #D97706;
  --danger:       #DC2626;   /* shortfalls only; use sparingly */
  --radius:       14px;
  --shadow:       0 1px 2px rgba(2,132,199,.06), 0 6px 20px rgba(2,132,199,.08);
  --font:         "Inter", system-ui, -apple-system, "Segoe UI", sans-serif;
}
```

### Rules
- Page background `--bg`; cards `--white` with `--border` and `--shadow`; sidebar/top-bar white with a thin sky-100 divider.
- Primary button: `--sky-600` background, white bold text; hover slightly darker; visible focus ring (`outline: 3px solid var(--sky-200)`).
- Secondary button: white with `--sky-600` border and text.
- Charts: spending doughnut uses a **sky-blue ramp** (sky-200 → sky-700) plus neutral greys, no rainbow. Forecast line `--sky-400`, shortfall windows shaded light red at low opacity.
- Positive money = `--success`, negative = `--ink` (not red; red is reserved for shortfall warnings).
- Font: Inter from Google Fonts with the system fallback stack above.
- Layout: left sidebar on desktop (≥900px), bottom tab bar on mobile. **Mobile-first**; everything must work at 375px width.
- Accessibility: text contrast ≥ 4.5:1, all inputs labelled, charts have a text summary beneath (e.g. "Lowest projected balance: ₹1,200 on 28 Dec").
- Use inline SVG icons (no icon font dependency). Keep icon style consistent (outline, 1.75px stroke).
- Money formatting: right-aligned, tabular numerals (`font-variant-numeric: tabular-nums`).

`base.html` provides: head/meta, sidebar, flash messages, `{% block content %}`, and loads `theme.css` first, then page CSS.

---

## 11. Security & Privacy Checklist

- Passwords hashed (`generate_password_hash`); never log them.
- CSRF on every POST form; JSON endpoints require session auth + `X-CSRFToken` header.
- Every query filtered by `current_user.id`. **No endpoint may fetch a record by id alone.**
- Validate and escape all user input; rely on Jinja autoescaping, never `|safe` on user data.
- Secrets only in `.env`; `.env` is in `.gitignore`; `.env.example` has dummy values.
- Rate-limit login and upload endpoints (Flask-Limiter, optional).
- Uploaded files are parsed in memory and not stored on disk.
- Settings → "Export my data" and "Delete my account" must actually work (privacy builds trust in fintech).
- Footer disclaimer on forecast pages: *"Estimates based on your past activity. Not financial advice."*
- Do not connect real bank accounts in the MVP. CSV/manual only.

---

## 12. Build Order (milestones)

Stop after each and report.

1. **Skeleton:** app factory, config, `base.html`, `theme.css`, landing page, `python run.py` works.
2. **Auth + DB:** models, migrations, register/login/logout, protected dashboard shell.
3. **Transactions:** manual add, list, filter, edit, delete. Money helper + tests.
4. **CSV import:** upload, mapping, preview, dedupe. Sample file in `seed/`.
5. **Categorizer (rules only)** + user rules + tests. Then add the **LLM fallback** behind `AI_ENABLED`.
6. **Dashboard charts:** doughnut + income/expense bars with real data.
7. **Subscription detector** + Subscriptions page + tests.
8. **Forecaster** + Forecast page + shortfall detection + tests (most important tests in the project).
9. **Nudges:** engine, templates, LLM wording, dashboard cards, CLI command.
10. **What-if sliders** + goals + tax reserve.
11. **Settings, plan gating hooks, export/delete data.**
12. **Polish:** empty states, keyboard shortcuts, undo toasts, responsive pass, README.

**Definition of done (per milestone):** runs without errors, has at least one test where logic exists, UI matches §10, no secrets committed, summary written.

---

## 13. Testing Expectations

- `test_forecast.py`: steady salary, irregular income (conservative vs average), shortfall window detection, manual invoice override, <2 months history → low confidence.
- `test_subscriptions.py`: monthly detection, ±3 day jitter, price hike, non-recurring merchant ignored.
- `test_categorizer.py`: user rule beats keyword rule; unknown merchant with AI off → Uncategorized; malformed LLM JSON handled.
- Mock the Anthropic client in tests. **Tests must never call the real API.**

---

## 14. Code Style

- PEP 8, type hints on service functions, docstrings on public functions (one line is fine).
- Names: `snake_case` functions, `PascalCase` classes, descriptive (`detect_recurring_charges`, not `drc`).
- Blueprints per area; routes stay thin, logic lives in `services/`.
- Frontend JS: ES modules, no jQuery, `fetch` for APIs, no inline `onclick`.
- Commit messages: imperative, small commits (`Add CSV importer preview step`).

---

## 15. Do NOT

- Do not use floats for money.
- Do not let the LLM compute or invent financial numbers.
- Do not send personal identifiers to the LLM.
- Do not add React/Vue/Tailwind/Docker/Celery in the MVP.
- Do not store raw bank credentials or integrate bank APIs yet.
- Do not use red/orange/purple as brand colors; palette is white + sky blue.
- Do not claim forecasts are accurate or guaranteed.
- Do not rewrite working files wholesale to make small changes.

---

## 16. Future Ideas (parking lot, not for MVP)

Account Aggregator / bank-feed integration, UPI SMS parsing, invoice tracker with late-payment reminders, GST/advance-tax estimator for Indian freelancers, WhatsApp/email nudges, Razorpay subscriptions for the Pro plan, multi-currency for clients abroad, PWA install.
