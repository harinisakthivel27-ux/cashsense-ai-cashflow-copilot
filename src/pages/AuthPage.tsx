import { useState, type FormEvent } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { UserProfile } from '../../shared/types.ts';
import { apiFetch, setAuthToken } from '../lib/api.ts';

interface AuthPageProps {
  initialMode: 'login' | 'register';
  onBack: () => void;
  onAuthenticated: (user: UserProfile) => void;
  onTryDemo: () => void;
  demoLoading: boolean;
}

export function AuthPage({
  initialMode,
  onBack,
  onAuthenticated,
  onTryDemo,
  demoLoading,
}: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body =
        mode === 'login' ? { email, password } : { email, password, displayName };
      const res = await apiFetch<{ token: string; user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7FBFE] flex flex-col justify-center px-4 py-10">
      <div className="max-w-md w-full mx-auto">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0369A1] hover:underline mb-6"
        >
          <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
          Back to CashSense
        </button>

        <div className="cs-card p-6 sm:p-8">
          <div className="flex items-center justify-between mb-6">
            <h1 className="text-xl font-bold text-[#0F172A]">
              {mode === 'login' ? 'Sign in to CashSense' : 'Create your workspace'}
            </h1>
          </div>

          <div className="flex p-1 bg-[#F0F9FF] rounded-lg border border-[#E0F2FE] mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                mode === 'login' ? 'bg-white text-[#0369A1] shadow-sm' : 'text-[#64748B]'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                mode === 'register' ? 'bg-white text-[#0369A1] shadow-sm' : 'text-[#64748B]'
              }`}
            >
              Create account
            </button>
          </div>

          {error && (
            <div className="mb-4 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-[#DC2626]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="displayName" className="block text-xs font-medium text-[#475569] mb-1">
                  Your name
                </label>
                <input
                  id="displayName"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Aarav Mehta"
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
                />
              </div>
            )}

            <div>
              <label htmlFor="email" className="block text-xs font-medium text-[#475569] mb-1">
                Email address
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@studio.com"
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-medium text-[#475569] mb-1">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm bg-white"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="cs-btn-primary w-full py-2.5 text-sm disabled:opacity-60"
            >
              {loading
                ? 'Please wait...'
                : mode === 'login'
                ? 'Sign in'
                : 'Create free account'}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#E2E8F0] text-center">
            <p className="text-xs text-[#64748B] mb-3">
              Want to explore 6 months of realistic freelancer data first?
            </p>
            <button
              type="button"
              onClick={onTryDemo}
              disabled={demoLoading}
              className="cs-btn-secondary w-full py-2 text-sm"
            >
              {demoLoading ? 'Opening demo...' : 'Open seeded demo workspace'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
