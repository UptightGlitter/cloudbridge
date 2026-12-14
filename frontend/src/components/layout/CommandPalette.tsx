import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Cloud,
  FolderOpen,
  ArrowLeftRight,
  Activity,
  CalendarClock,
  Settings,
  Sun,
  Moon,
  Globe,
  CornerDownLeft,
} from 'lucide-react';
import type { NavTab } from './AppLayout';
import type { RemoteInfo } from '../../types';
import { api } from '../../lib/api';
import { getCachedRemotes } from '../../lib/offlineCache';
import { useNetwork } from '../../contexts/NetworkContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useI18n } from '../../i18n';
import { Kbd } from '../ui';
import { cn } from '../../lib/utils';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onSelectTab: (tab: NavTab) => void;
  onOpenRemote: (remoteName: string) => void;
}

export function CommandPalette({ open, onClose, onSelectTab, onOpenRemote }: CommandPaletteProps) {
  const { resolvedTheme, setTheme } = useTheme();
  const { isOffline } = useNetwork();
  const { language, setLanguage, t } = useI18n();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [remotes, setRemotes] = useState<RemoteInfo[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIdx(0);
    setTimeout(() => inputRef.current?.focus(), 10);

    let cancelled = false;
    void getCachedRemotes().then((cached) => {
      if (!cancelled && cached) {
        setRemotes(cached.remotes);
      }
    });

    if (!isOffline) {
      api
        .listRemotes(false)
        .then((res) => {
          if (!cancelled) setRemotes(res.remotes);
        })
        .catch(() => undefined);
    }

    return () => {
      cancelled = true;
    };
  }, [open, isOffline]);

  const items = useMemo<CommandItem[]>(() => {
    const nav: CommandItem[] = [
      { id: 'nav-remotes', group: 'Navegação', label: t.nav.remotes, hint: 'Gerenciar conexões e cotas', icon: Cloud, action: () => onSelectTab('remotes') },
      { id: 'nav-explorer', group: 'Navegação', label: t.nav.explorer, hint: 'Navegar e pré-visualizar arquivos', icon: FolderOpen, action: () => onSelectTab('explorer') },
      { id: 'nav-transfer', group: 'Navegação', label: t.nav.transfer, hint: 'Transferência dois painéis', icon: ArrowLeftRight, action: () => onSelectTab('transfer') },
      { id: 'nav-queue', group: 'Navegação', label: t.nav.queue, hint: 'Monitor ao vivo e telemetria', icon: Activity, action: () => onSelectTab('queue') },
      { id: 'nav-schedules', group: 'Navegação', label: t.nav.schedules, hint: 'Tarefas cron recorrentes', icon: CalendarClock, action: () => onSelectTab('schedules') },
      { id: 'nav-settings', group: 'Navegação', label: t.nav.settings, hint: 'Performance, tema e segurança', icon: Settings, action: () => onSelectTab('settings') },
    ];

    const cloudItems: CommandItem[] = remotes.map((r) => ({
      id: `remote-${r.name}`,
      group: 'Nuvens Conectadas',
      label: `Abrir ${r.name}:`,
      hint: r.provider.toUpperCase(),
      icon: FolderOpen,
      action: () => onOpenRemote(r.name),
    }));

    const quick: CommandItem[] = [
      {
        id: 'toggle-theme',
        group: 'Preferências',
        label: resolvedTheme === 'dark' ? 'Mudar para tema Claro' : 'Mudar para tema Escuro',
        icon: resolvedTheme === 'dark' ? Sun : Moon,
        action: () => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'),
      },
      {
        id: 'toggle-lang',
        group: 'Preferências',
        label: language === 'pt-BR' ? 'Switch language to English (en-US)' : 'Alterar idioma para Português (pt-BR)',
        icon: Globe,
        action: () => setLanguage(language === 'pt-BR' ? 'en-US' : 'pt-BR'),
      },
    ];

    const all = [...nav, ...cloudItems, ...quick];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (i) => i.label.toLowerCase().includes(q) || (i.hint && i.hint.toLowerCase().includes(q)) || i.group.toLowerCase().includes(q)
    );
  }, [query, remotes, resolvedTheme, language, t, onSelectTab, onOpenRemote, setTheme, setLanguage]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && items[activeIdx]) {
      e.preventDefault();
      items[activeIdx].action();
      onClose();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-black/70 px-4 pt-[12vh] backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        onKeyDown={handleKeyDown}
        className="cb-surface w-full max-w-xl overflow-hidden rounded-lg"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
          <Search className="h-4 w-4 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ir para tela, abrir nuvem ou executar comando..."
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <Kbd>ESC</Kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              Nenhum comando encontrado para "{query}".
            </div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === activeIdx;
              const prevGroup = idx > 0 ? items[idx - 1].group : null;
              return (
                <React.Fragment key={item.id}>
                  {item.group !== prevGroup && (
                    <div className="px-2.5 pb-1 pt-2.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => {
                      item.action();
                      onClose();
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-[13px] transition-colors cursor-pointer',
                      isSelected
                        ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)]'
                    )}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      <span className="truncate font-medium">{item.label}</span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      {item.hint && (
                        <span className="hidden text-[11px] text-[var(--text-muted)] sm:inline">
                          {item.hint}
                        </span>
                      )}
                      {isSelected && <CornerDownLeft className="h-3.5 w-3.5 text-[var(--text-muted)]" />}
                    </span>
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-3.5 py-2 text-[11px] text-[var(--text-muted)]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> navegar
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd>↵</Kbd> selecionar
            </span>
          </div>
          <span className="font-mono">CloudBridge</span>
        </div>
      </div>
    </div>
  );
}
