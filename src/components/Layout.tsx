import type { ReactNode } from 'react';
import {
  CalendarRange,
  FileText,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Repeat,
  Settings,
  Target,
  TrendingUp,
} from 'lucide-react';
import type { UserProfile } from '../../shared/types.ts';

export type AppRoute =
  | 'dashboard'
  | 'transactions'
  | 'subscriptions'
  | 'forecast'
  | 'goals'
  | 'weekly'
  | 'settings';

export interface ToastMessage {
  id: number;
  text: string;
  undoLabel?: string;
  onUndo?: () => void;
}

interface LayoutProps {
  user: UserProfile;
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onLogout: () => void;
  toast: ToastMessage | null;
  onDismissToast: () => void;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ id: AppRoute; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'transactions', label: 'Transactions', icon: ListOrdered },
  { id: 'subscriptions', label: 'Subscriptions', icon: Repeat },
  { id: 'forecast', label: 'Forecast', icon: TrendingUp },
  { id: 'goals', label: 'Goals', icon: Target },
  { id: 'weekly', label: 'Weekly Digest', icon: FileText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const MOBILE_TABS: Array<{ id: AppRoute; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
  { id: 'transactions', label: 'Ledger', icon: ListOrdered },
  { id: 'forecast', label: 'Forecast', icon: TrendingUp },
  { id: 'subscriptions', label: 'Recurring', icon: Repeat },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Layout({
  user,
  activeRoute,
  onNavigate,
  onLogout,
  toast,
  onDismissToast,
  children,
}: LayoutProps) {
  return (
    <div className="min-h-screen bg-[#F7FBFE] text-[#0F172A] flex flex-col min-[900px]:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="no-print hidden min-[900px]:flex w-60 shrink-0 flex-col justify-between bg-white border-r border-[#E0F2FE] px-4 py-6 sticky top-0 h-screen">
        <div>
          <div className="px-3 mb-7 flex items-center justify-between">
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="text-xl font-bold tracking-tight text-[#0F172A] whitespace-nowrap"
            >
              Cash<span className="text-[#0284C7]">Sense</span>
            </button>
          </div>

          <nav aria-label="Primary navigation" className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeRoute === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#F0F9FF] text-[#0369A1] font-semibold'
                      : 'text-[#475569] hover:bg-[#F7FBFE] hover:text-[#0F172A]'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={1.75} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-[#E0F2FE]">
          <div className="px-3 mb-3">
            <div className="text-sm font-semibold text-[#0F172A] truncate">{user.displayName}</div>
            <div className="text-xs text-[#64748B] truncate">
              {user.plan === 'pro' ? 'Pro plan' : 'Free plan'} · {user.currencySymbol}
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium text-[#64748B] hover:text-[#0F172A] hover:bg-[#F7FBFE] transition-colors"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.75} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="no-print min-[900px]:hidden bg-white border-b border-[#E0F2FE] px-4 py-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap"
        >
          Cash<span className="text-[#0284C7]">Sense</span>
        </button>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('goals')}
            className="text-xs font-medium text-[#0369A1] hover:underline whitespace-nowrap"
          >
            Goals
          </button>
          <button
            type="button"
            onClick={() => onNavigate('weekly')}
            className="text-xs font-medium text-[#0369A1] hover:underline whitespace-nowrap flex items-center gap-1"
          >
            <CalendarRange className="w-3.5 h-3.5" strokeWidth={1.75} />
            Weekly
          </button>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="flex-1 min-w-0 pb-20 min-[900px]:pb-10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">{children}</div>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="no-print min-[900px]:hidden fixed bottom-0 inset-x-0 bg-white border-t border-[#E0F2FE] flex items-center justify-around h-14 z-30"
      >
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeRoute === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onNavigate(tab.id)}
              className={`flex flex-col items-center justify-center min-w-[56px] h-11 text-[11px] font-medium transition-colors ${
                isActive ? 'text-[#0284C7] font-semibold' : 'text-[#64748B]'
              }`}
            >
              <Icon className="w-4 h-4 mb-0.5" strokeWidth={1.75} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Toast / 5-second Undo Banner */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-16 min-[900px]:bottom-6 right-4 sm:right-6 z-50 bg-[#0F172A] text-white px-4 py-3 rounded-xl shadow-lg flex items-center gap-4 text-sm max-w-sm"
        >
          <span className="flex-1">{toast.text}</span>
          {toast.onUndo && (
            <button
              type="button"
              onClick={() => {
                toast.onUndo?.();
                onDismissToast();
              }}
              className="text-[#38BDF8] font-semibold hover:underline whitespace-nowrap shrink-0"
            >
              {toast.undoLabel ?? 'Undo'}
            </button>
          )}
          <button
            type="button"
            onClick={onDismissToast}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-white text-xs"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
