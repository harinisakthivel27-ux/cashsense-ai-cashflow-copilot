import { ArrowRight, Check } from 'lucide-react';

interface LandingPageProps {
  onTryDemo: () => void;
  onGoAuth: (mode: 'login' | 'register') => void;
  demoLoading: boolean;
}

export function LandingPage({ onTryDemo, onGoAuth, demoLoading }: LandingPageProps) {
  return (
    <div className="min-h-screen bg-[#F7FBFE] text-[#0F172A]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="bg-white border-b border-[#E0F2FE]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-xl font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
          >
            Cash<span className="text-[#0284C7]">Sense</span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#475569]">
            <a href="#capabilities" className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#forecast-preview" className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0">
              Forecast Engine
            </a>
            <a href="#pricing" className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0">
              Plans
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onGoAuth('login')}
              className="text-sm font-medium text-[#0369A1] hover:underline whitespace-nowrap shrink-0 px-2 py-1"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={onTryDemo}
              disabled={demoLoading}
              className="cs-btn-primary px-4 py-2 text-sm whitespace-nowrap shrink-0"
            >
              {demoLoading ? 'Opening...' : 'Try demo'}
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero Split */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-16 lg:pt-20 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center">
              <p className="text-sm font-medium text-[#0369A1] mb-3">
                Built for freelancers · Variable income · Zero bank credentials
              </p>
              <h1
                className="font-extrabold tracking-tight text-[#0F172A] leading-[1.12] [text-wrap:balance]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)' }}
              >
                See where your cash runs short before your rent hits.
              </h1>
              <p className="mt-5 text-base sm:text-lg text-[#475569] max-w-xl leading-relaxed">
                CashSense turns messy bank CSVs into automatic categories, catches forgotten renewals, and projects your next 45 days using conservative freelancer math.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={onTryDemo}
                  disabled={demoLoading}
                  className="cs-btn-primary px-6 py-3 text-sm inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <span>{demoLoading ? 'Loading demo workspace...' : 'Try live demo'}</span>
                  <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => onGoAuth('register')}
                  className="cs-btn-secondary px-6 py-3 text-sm whitespace-nowrap"
                >
                  Create free account
                </button>
              </div>
            </div>

            {/* Mechanism-to-Outcome Interactive Preview Card */}
            <div id="forecast-preview" className="lg:col-span-5 flex">
              <div className="cs-card p-6 w-full flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between text-xs text-[#64748B] pb-4 border-b border-[#E2E8F0]">
                    <span>Sample 45-day cash-flow projection</span>
                    <span className="font-medium text-[#0369A1]">Conservative mode</span>
                  </div>

                  <div className="mt-5 grid grid-cols-2 gap-4">
                    <div>
                      <div className="text-xs text-[#64748B]">Current balance</div>
                      <div className="text-2xl font-bold font-money text-[#0F172A] mt-0.5">₹19,400</div>
                    </div>
                    <div>
                      <div className="text-xs text-[#64748B]">Safe to spend (14d)</div>
                      <div className="text-2xl font-bold font-money text-[#0369A1] mt-0.5">₹1,140</div>
                    </div>
                  </div>

                  {/* Clean inline SVG mini projection curve */}
                  <div className="mt-6 bg-[#F0F9FF] rounded-xl p-4 border border-[#E0F2FE]">
                    <div className="flex items-center justify-between text-xs text-[#0369A1] mb-2">
                      <span>Projected shortfall window</span>
                      <span className="font-money font-semibold text-[#DC2626]">-₹6,000 on 28th</span>
                    </div>
                    <svg
                      viewBox="0 0 320 96"
                      className="w-full h-24 overflow-visible"
                      role="img"
                      aria-label="Sample cash-flow projection curve showing temporary shortfall before client retainer arrives"
                    >
                      <rect x="135" y="10" width="82" height="76" fill="rgba(220,38,38,0.08)" rx="4" />
                      <line x1="0" y1="62" x2="320" y2="62" stroke="#94A3B8" strokeWidth="1.2" strokeDasharray="4 4" />
                      <path
                        d="M 4 28 L 72 34 L 135 56 L 185 82 L 222 72 L 244 16 L 316 24"
                        fill="none"
                        stroke="#0284C7"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <circle cx="185" cy="82" r="4" fill="#DC2626" />
                      <circle cx="244" cy="16" r="4" fill="#059669" />
                    </svg>
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t border-[#E2E8F0]">
                  <div className="text-xs font-semibold text-[#DC2626]">Proactive shortfall nudge</div>
                  <p className="text-sm text-[#334155] mt-1 leading-relaxed">
                    You may dip ₹6,000 below your buffer around the 28th. Rent and 3 renewals land before PixelCraft Studio pays on the 30th. Pause Cult.fit or send Client B’s invoice early.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Numbered Capabilities */}
        <section id="capabilities" className="bg-white border-y border-[#E0F2FE] py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="text-2xl sm:text-3xl font-bold text-[#0F172A] [text-wrap:balance]">
              Built to answer four questions every freelancer dreads
            </h2>
            <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="p-6 rounded-2xl border border-[#E2E8F0] bg-[#F7FBFE]">
                <div className="text-xs font-semibold text-[#0369A1]">01. Automatic categorization</div>
                <h3 className="text-lg font-semibold text-[#0F172A] mt-2">
                  Rules first, AI fallback for messy bank lines
                </h3>
                <p className="text-sm text-[#475569] mt-2 leading-relaxed">
                  Your custom rules always win, built-in patterns catch Indian & global merchants instantly, and Gemini categorizes unknown vendors without ever seeing account numbers.
                </p>
              </div>
              <div className="p-6 rounded-2xl border border-[#E2E8F0] bg-[#F7FBFE]">
                <div className="text-xs font-semibold text-[#0369A1]">02. Subscription leak radar</div>
                <h3 className="text-lg font-semibold text-[#0F172A] mt-2">
                  Spot renewals & silent price hikes early
                </h3>
                <p className="text-sm text-[#475569] mt-2 leading-relaxed">
                  Detects weekly, monthly, and yearly recurring charges even with ±3 day billing jitter, and flags unused renewals or sudden price increases.
                </p>
              </div>
              <div className="p-6 rounded-2xl border border-[#E2E8F0] bg-[#F7FBFE]">
                <div className="text-xs font-semibold text-[#0369A1]">03. Conservative forecasting</div>
                <h3 className="text-lg font-semibold text-[#0F172A] mt-2">
                  Pure deterministic math for irregular paydays
                </h3>
                <p className="text-sm text-[#475569] mt-2 leading-relaxed">
                  Projects daily balances up to 45 days ahead using your 25th-percentile monthly income and latest observed pay date—plus instant What-If sliders.
                </p>
              </div>
              <div className="p-6 rounded-2xl border border-[#E2E8F0] bg-[#F7FBFE]">
                <div className="text-xs font-semibold text-[#0369A1]">04. Privacy & control</div>
                <h3 className="text-lg font-semibold text-[#0F172A] mt-2">
                  CSV & manual entry only, full export anytime
                </h3>
                <p className="text-sm text-[#475569] mt-2 leading-relaxed">
                  No bank logins stored. Export your entire ledger as JSON or CSV, or delete your account in one click from Settings.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Pricing Comparison */}
        <section id="pricing" className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
          <div className="max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-bold text-[#0F172A]">Simple plans for solo operators</h2>
            <p className="text-sm text-[#64748B] mt-2">
              Test both Free and Pro features anytime using the plan toggle inside Settings.
            </p>
          </div>
          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="cs-card p-6">
              <div className="text-xs font-medium text-[#64748B]">For getting organized</div>
              <h3 className="text-xl font-bold text-[#0F172A] mt-1">Free</h3>
              <ul className="mt-5 space-y-2.5 text-sm text-[#334155]">
                <li className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-[#0284C7]" strokeWidth={2} />
                  <span>Unlimited CSV imports with duplicate protection</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-[#0284C7]" strokeWidth={2} />
                  <span>Rule + AI transaction categorization</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-[#0284C7]" strokeWidth={2} />
                  <span>7-day cash-flow forecast & up to 3 nudges/week</span>
                </li>
              </ul>
            </div>
            <div className="cs-card p-6 border-[#BAE6FD]">
              <div className="text-xs font-medium text-[#0369A1]">For full runway visibility</div>
              <h3 className="text-xl font-bold text-[#0F172A] mt-1">Pro</h3>
              <ul className="mt-5 space-y-2.5 text-sm text-[#334155]">
                <li className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-[#0284C7]" strokeWidth={2} />
                  <span>Full 45-day cash-flow forecast & shortfall driver analysis</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-[#0284C7]" strokeWidth={2} />
                  <span>Interactive What-If sliders (late client, cancel sub, one-time spend)</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-[#0284C7]" strokeWidth={2} />
                  <span>Unlimited proactive nudges & goal weekly automation</span>
                </li>
              </ul>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E0F2FE] bg-white py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#64748B]">
          <span>CashSense · AI Cash-Flow Copilot for Freelancers</span>
          <span>Forecasts are estimates based on past activity, not financial advice.</span>
        </div>
      </footer>
    </div>
  );
}
