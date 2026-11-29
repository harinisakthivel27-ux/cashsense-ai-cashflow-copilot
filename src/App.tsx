import { useCallback, useRef, useState } from 'react';
import type { UserProfile } from '../shared/types.ts';
import { CsvImportModal } from './components/CsvImportModal.tsx';
import { type AppRoute, Layout, type ToastMessage } from './components/Layout.tsx';
import { apiFetch, setAuthToken } from './lib/api.ts';
import { AuthPage } from './pages/AuthPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { ForecastPage } from './pages/ForecastPage.tsx';
import { GoalsPage } from './pages/GoalsPage.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { SubscriptionsPage } from './pages/SubscriptionsPage.tsx';
import { TransactionsPage } from './pages/TransactionsPage.tsx';
import { WeeklyPage } from './pages/WeeklyPage.tsx';

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authScreen, setAuthScreen] = useState<'landing' | 'login' | 'register'>('landing');
  const [activeRoute, setActiveRoute] = useState<AppRoute>('dashboard');
  const [demoLoading, setDemoLoading] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback(
    (text: string, undo?: { label: string; onUndo: () => void }) => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      const id = Date.now();
      setToast({ id, text, undoLabel: undo?.label, onUndo: undo?.onUndo });
      toastTimerRef.current = window.setTimeout(() => {
        setToast((curr) => (curr?.id === id ? null : curr));
      }, 5000);
    },
    []
  );

  const handleTryDemo = async () => {
    setDemoLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/demo', {
        method: 'POST',
      });
      setAuthToken(res.token);
      setUser(res.user);
      setActiveRoute('dashboard');
      showToast('Signed in to demo freelancer workspace.');
    } finally {
      setDemoLoading(false);
    }
  };

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setAuthScreen('landing');
  };

  if (!user) {
    if (authScreen === 'landing') {
      return (
        <LandingPage
          onTryDemo={handleTryDemo}
          onGoAuth={(mode) => setAuthScreen(mode)}
          demoLoading={demoLoading}
        />
      );
    }
    return (
      <AuthPage
        initialMode={authScreen}
        onBack={() => setAuthScreen('landing')}
        onAuthenticated={(u) => {
          setUser(u);
          setActiveRoute('dashboard');
        }}
        onTryDemo={handleTryDemo}
        demoLoading={demoLoading}
      />
    );
  }

  return (
    <Layout
      user={user}
      activeRoute={activeRoute}
      onNavigate={setActiveRoute}
      onLogout={handleLogout}
      toast={toast}
      onDismissToast={() => setToast(null)}
    >
      {activeRoute === 'dashboard' && (
        <DashboardPage
          onNavigate={setActiveRoute}
          onOpenImport={() => setImportOpen(true)}
          onToast={(t) => showToast(t)}
          refreshKey={refreshKey}
        />
      )}
      {activeRoute === 'transactions' && (
        <TransactionsPage
          user={user}
          onOpenImport={() => setImportOpen(true)}
          onToast={showToast}
          refreshKey={refreshKey}
        />
      )}
      {activeRoute === 'subscriptions' && (
        <SubscriptionsPage user={user} onToast={(t) => showToast(t)} />
      )}
      {activeRoute === 'forecast' && (
        <ForecastPage user={user} onNavigate={setActiveRoute} onToast={(t) => showToast(t)} />
      )}
      {activeRoute === 'goals' && <GoalsPage user={user} onToast={(t) => showToast(t)} />}
      {activeRoute === 'weekly' && <WeeklyPage user={user} />}
      {activeRoute === 'settings' && (
        <SettingsPage
          user={user}
          onUserUpdated={setUser}
          onAccountDeleted={handleLogout}
          onToast={(t) => showToast(t)}
        />
      )}

      <CsvImportModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={(summary) => {
          setRefreshKey((k) => k + 1);
          showToast(summary);
        }}
        currencySymbol={user.currencySymbol}
        locale={user.locale}
      />
    </Layout>
  );
}
