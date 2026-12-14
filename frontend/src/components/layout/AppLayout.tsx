import React, { useEffect, useState } from 'react';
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
  Search,
  Zap,
  WifiOff,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useNetwork } from '../../contexts/NetworkContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useEvents } from '../../contexts/EventsContext';
import { useI18n } from '../../i18n';
import { formatSpeed } from '../../lib/format';
import { OFFLINE_ACTION_TOOLTIP } from '../../lib/networkMonitor';
import { cn } from '../../lib/utils';
import { Button, Kbd, SpeedSparkline, StatusDot } from '../ui';
import { CommandPalette } from './CommandPalette';

export type NavTab = 'remotes' | 'explorer' | 'transfer' | 'queue' | 'schedules' | 'settings';

interface AppLayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenRemote: (remoteName: string) => void;
  children: React.ReactNode;
}

export function AppLayout({ activeTab, onSelectTab, onOpenRemote, children }: AppLayoutProps) {
  const { user, logout, usingDefaultPassword, offlineShell, refreshUser } = useAuth();
  const { isOffline, checking, retryConnection } = useNetwork();
  const { resolvedTheme, setTheme } = useTheme();
  const { activeCount, runningCount, aggregateSpeed, speedHistory, connected } = useEvents();
  const { t } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  const showOfflineBanner = isOffline || offlineShell;

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleRetryConnection = async () => {
    const ok = await retryConnection();
    if (ok) {
      await refreshUser();
    }
  };

  const navGroups: Array<{
    label: string;
    items: Array<{
      id: NavTab;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      badge?: number;
    }>;
  }> = [
    {
      label: 'WORKSPACE',
      items: [
        { id: 'remotes', label: t.nav.remotes, icon: Cloud },
        { id: 'explorer', label: t.nav.explorer, icon: FolderOpen },
        { id: 'transfer', label: t.nav.transfer, icon: ArrowLeftRight },
      ],
    },
    {
      label: 'OPERAÇÕES',
      items: [
        {
          id: 'queue',
          label: t.nav.queue,
          icon: Activity,
          badge: activeCount > 0 ? activeCount : undefined,
        },
        { id: 'schedules', label: t.nav.schedules, icon: CalendarClock },
      ],
    },
    {
      label: 'SISTEMA',
      items: [{ id: 'settings', label: t.nav.settings, icon: Settings }],
    },
  ];

  const currentTabLabel =
    navGroups.flatMap((g) => g.items).find((i) => i.id === activeTab)?.label || t.appName;

  const handleNav = (id: NavTab) => {
    onSelectTab(id);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[var(--bg-surface)]">
      {/* Brand header */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--accent-ink)] text-[var(--accent-ink-fg)]">
            <ArrowLeftRight className="h-3.5 w-3.5" />
          </div>
          <span className="truncate text-sm font-semibold tracking-tight text-[var(--text-primary)]">
            CloudBridge
          </span>
        </div>
        <span className="font-mono text-[10px] text-[var(--text-muted)]">v1.3</span>
      </div>

      {/* Grouped Navigation */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
        {navGroups.map((group) => (
          <div key={group.label}>
            <div className="mb-1.5 px-2.5 font-mono text-[10px] font-medium tracking-wider text-[var(--text-muted)]">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    className={cn(
                      'group relative flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors cursor-pointer',
                      active
                        ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    {active && (
                      <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-emerald-500" />
                    )}
                    <span className="flex items-center gap-2.5">
                      <Icon
                        className={cn(
                          'h-4 w-4 transition-colors',
                          active
                            ? 'text-[var(--text-primary)]'
                            : 'text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]'
                        )}
                      />
                      {item.label}
                    </span>
                    {item.badge !== undefined && (
                      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-emerald-500/15 px-1.5 font-mono text-[11px] font-semibold text-emerald-500 tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Live Transfer Telemetry Mini-Widget */}
      <div className="space-y-2.5 border-t border-[var(--border-subtle)] p-3">
        <button
          type="button"
          onClick={() => handleNav('queue')}
          className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-left transition-colors hover:border-[var(--border-strong)] cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 font-mono text-[var(--text-secondary)]">
              <StatusDot
                state={
                  showOfflineBanner
                    ? 'warn'
                    : runningCount > 0
                      ? 'ok'
                      : connected
                        ? 'idle'
                        : 'warn'
                }
                pulse={runningCount > 0 && !showOfflineBanner}
              />
              {showOfflineBanner
                ? 'Modo offline'
                : runningCount > 0
                  ? `${runningCount} ativa(s)`
                  : connected
                    ? 'Engine ociosa'
                    : 'Reconectando'}
            </span>
            <span className="font-mono text-[11px] font-semibold text-[var(--text-primary)] tabular-nums">
              {showOfflineBanner ? 'CACHE' : formatSpeed(aggregateSpeed)}
            </span>
          </div>
          {runningCount > 0 && !showOfflineBanner && (
            <div className="mt-2">
              <SpeedSparkline data={speedHistory} height={26} />
            </div>
          )}
        </button>

        {/* User footer */}
        <div className="flex items-center justify-between px-1">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] font-mono text-[10px] font-semibold uppercase text-[var(--text-primary)]">
              {user?.username?.slice(0, 2) || 'AD'}
            </div>
            <span className="truncate text-xs font-medium text-[var(--text-secondary)]">
              {user?.username || 'offline'}
            </span>
          </div>
          <button
            type="button"
            disabled={showOfflineBanner}
            onClick={() => void logout()}
            title={showOfflineBanner ? OFFLINE_ACTION_TOOLTIP : t.nav.logout}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-[var(--text-muted)] enabled:hover:bg-red-500/10 enabled:hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            {t.nav.logout}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-[228px] shrink-0 border-r border-[var(--border-subtle)] lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-black/70 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="w-64 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-12 items-center justify-end border-b border-[var(--border-subtle)] px-3">
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="h-[calc(100%-3rem)]">{sidebarContent}</div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Utility Bar */}
        <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-xs">
              <span className="hidden font-mono text-[var(--text-muted)] sm:inline">cloudbridge</span>
              <span className="hidden text-[var(--text-muted)] sm:inline">/</span>
              <span className="truncate font-semibold text-[var(--text-primary)]">
                {currentTabLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Command Palette Trigger */}
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="flex h-8 items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)] cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Buscar ou navegar...</span>
              <Kbd className="hidden sm:inline-flex">⌘K</Kbd>
            </button>

            {/* Live Speed Pill when transferring */}
            {runningCount > 0 && !showOfflineBanner && (
              <button
                type="button"
                onClick={() => onSelectTab('queue')}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2.5 font-mono text-xs font-medium text-emerald-500 tabular-nums cursor-pointer"
              >
                <Zap className="h-3.5 w-3.5" />
                {formatSpeed(aggregateSpeed)}
              </button>
            )}

            {/* Theme toggle */}
            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              title="Alternar tema"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </header>

        {/* Offline / Unreachable Server Banner */}
        {showOfflineBanner && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-[var(--signal-warn-bg)] px-4 py-2 text-xs text-[var(--signal-warn)]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              <span className="font-semibold">Sem conexão com o servidor</span>
              <span className="hidden text-[var(--text-secondary)] sm:inline">
                — navegando pelas listagens salvas localmente.
              </span>
            </div>
            <Button
              size="xs"
              variant="outline"
              loading={checking}
              onClick={() => void handleRetryConnection()}
              className="shrink-0"
            >
              {!checking && <RefreshCw className="h-3 w-3" />}
              Tentar novamente
            </Button>
          </div>
        )}

        {usingDefaultPassword && !showOfflineBanner && (
          <div className="flex items-center justify-between gap-3 border-b border-amber-500/25 bg-amber-500/10 px-4 py-1.5 text-xs text-amber-500">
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

        <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">{children}</main>
      </div>

      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        onSelectTab={onSelectTab}
        onOpenRemote={onOpenRemote}
      />
    </div>
  );
}
