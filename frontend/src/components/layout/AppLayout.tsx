import React, { useState } from 'react';
import {
  Cloud,
  FolderOpen,
  ArrowLeftRight,
  Activity,
  CalendarClock,
  Settings,
  LogOut,
  Sun,
  Moon,
  Menu,
  X,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useEvents } from '../../contexts/EventsContext';
import { useI18n } from '../../i18n';
import { cn } from '../../lib/utils';

export type NavTab = 'remotes' | 'explorer' | 'transfer' | 'queue' | 'schedules' | 'settings';

interface AppLayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  children: React.ReactNode;
}

export function AppLayout({ activeTab, onSelectTab, children }: AppLayoutProps) {
  const { user, logout, usingDefaultPassword } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const { activeCount, connected } = useEvents();
  const { t } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }> = [
    { id: 'remotes', label: t.nav.remotes, icon: Cloud },
    { id: 'explorer', label: t.nav.explorer, icon: FolderOpen },
    { id: 'transfer', label: t.nav.transfer, icon: ArrowLeftRight },
    { id: 'queue', label: t.nav.queue, icon: Activity, badge: activeCount > 0 ? activeCount : undefined },
    { id: 'schedules', label: t.nav.schedules, icon: CalendarClock },
    { id: 'settings', label: t.nav.settings, icon: Settings },
  ];

  const handleNav = (id: NavTab) => {
    onSelectTab(id);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center gap-3 border-b border-slate-200 px-5 dark:border-slate-800">
        <img src="/icon.svg" alt="CloudBridge" className="h-8 w-8 rounded-lg shadow-xs" />
        <div className="min-w-0">
          <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
            {t.appName}
          </div>
          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
            {t.appTagline}
          </div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={cn(
                'flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer',
                active
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
              )}
            >
              <span className="flex items-center gap-3">
                <Icon className={cn('h-4 w-4', active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400')} />
                {item.label}
              </span>
              {item.badge !== undefined && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-600 px-1.5 text-[11px] font-semibold text-white tabular-nums">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 p-3 space-y-2 dark:border-slate-800">
        <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/60">
          <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
            {connected ? (
              <Wifi className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-amber-500" />
            )}
            {connected ? 'Tempo real ativo' : 'Reconectando...'}
          </span>
          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
            title="Alternar tema"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white cursor-pointer"
          >
            {resolvedTheme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        </div>

        <div className="flex items-center justify-between px-2 py-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white uppercase">
              {user?.username?.slice(0, 2) || 'AD'}
            </div>
            <span className="truncate text-xs font-medium text-slate-700 dark:text-slate-200">
              {user?.username}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            title={t.nav.logout}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/50 dark:hover:text-red-400 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            {t.nav.logout}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-slate-950/60 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="w-64 bg-white shadow-2xl dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-end p-2 lg:hidden">
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="h-[calc(100%-3rem)]">{sidebarContent}</div>
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Mobile header */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <img src="/icon.svg" alt="CloudBridge" className="h-6 w-6 rounded-md" />
            <span className="text-sm font-bold text-slate-900 dark:text-white">{t.appName}</span>
          </div>
          {activeCount > 0 && (
            <button
              type="button"
              onClick={() => onSelectTab('queue')}
              className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
            >
              <Activity className="h-3.5 w-3.5 animate-pulse" />
              {activeCount}
            </button>
          )}
        </header>

        {usingDefaultPassword && (
          <div className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
            <span>{t.login.defaultPasswordWarning}</span>
            <button
              type="button"
              onClick={() => onSelectTab('settings')}
              className="shrink-0 font-semibold underline hover:no-underline cursor-pointer"
            >
              {t.nav.settings}
            </button>
          </div>
        )}

        <main className="flex-1 overflow-y-auto p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
