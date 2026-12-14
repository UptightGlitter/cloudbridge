import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Upload,
  RefreshCw,
  FolderOpen,
  PlugZap,
  Pencil,
  Trash2,
  Cloud,
  HardDrive,
  ArrowUpRight,
  LayoutGrid,
  List as ListIcon,
  Zap,
  Loader2,
} from 'lucide-react';
import { api, isNetworkFailure } from '../lib/api';
import { OFFLINE_ACTION_TOOLTIP } from '../lib/networkMonitor';
import { getCachedProviders, getCachedRemotes } from '../lib/offlineCache';
import type { ProviderDefinition, RemoteInfo } from '../types';
import { useI18n } from '../i18n';
import { useToast } from '../contexts/ToastContext';
import { useNetwork } from '../contexts/NetworkContext';
import { useEvents } from '../contexts/EventsContext';
import { formatBytes, formatSpeed } from '../lib/format';
import { Button, Card, Badge, ProgressBar, ConfirmDialog, StatusDot } from '../components/ui';
import { RemoteWizardModal } from '../components/remotes/RemoteWizardModal';
import { ImportConfigModal } from '../components/remotes/ImportConfigModal';
import { cn } from '../lib/utils';

interface RemotesPageProps {
  onOpenExplorer: (remoteName: string) => void;
}

export function RemotesPage({ onOpenExplorer }: RemotesPageProps) {
  const { t } = useI18n();
  const { toast } = useToast();
  const { isOffline, reconnectTick } = useNetwork();
  const { activeCount, aggregateSpeed } = useEvents();

  const [remotes, setRemotes] = useState<RemoteInfo[]>([]);
  const [providers, setProviders] = useState<ProviderDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [revalidating, setRevalidating] = useState(false);
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [testingName, setTestingName] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; latencyMs: number; error?: string }>
  >({});

  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingRemote, setEditingRemote] = useState<RemoteInfo | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [deletingRemote, setDeletingRemote] = useState<RemoteInfo | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    const [cachedRemotes, cachedProviders] = await Promise.all([
      getCachedRemotes(),
      getCachedProviders(),
    ]);

    const hadCache = Boolean(cachedRemotes && cachedRemotes.remotes.length > 0);
    if (cachedRemotes) {
      setRemotes(cachedRemotes.remotes);
    }
    if (cachedProviders) {
      setProviders(cachedProviders);
    }
    if (hadCache) {
      setLoading(false);
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setLoading(false);
      setRevalidating(false);
      return;
    }

    if (hadCache) {
      setRevalidating(true);
    } else {
      setLoading(true);
    }

    try {
      const [provRes, remRes] = await Promise.all([api.getProviders(), api.listRemotes(true)]);
      setProviders(provRes.providers);
      setRemotes(remRes.remotes);
    } catch (err) {
      if (!isNetworkFailure(err)) {
        toast({
          title: err instanceof Error ? err.message : 'Erro ao carregar nuvens.',
          variant: 'error',
        });
      }
    } finally {
      setLoading(false);
      setRevalidating(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadData();
  }, [loadData, reconnectTick]);

  const totals = useMemo(() => {
    let totalCapacity = 0;
    let totalUsed = 0;
    let reportingCount = 0;
    for (const r of remotes) {
      if (r.about?.supported && (r.about.total || 0) > 0) {
        totalCapacity += r.about.total || 0;
        totalUsed += r.about.used || 0;
        reportingCount++;
      }
    }
    return {
      totalCapacity,
      totalUsed,
      totalFree: Math.max(0, totalCapacity - totalUsed),
      pct: totalCapacity > 0 ? Math.round((totalUsed / totalCapacity) * 100) : 0,
      reportingCount,
    };
  }, [remotes]);

  const handleTest = async (name: string) => {
    if (isOffline) return;
    setTestingName(name);
    try {
      const res = await api.testRemote(name);
      setTestResults((prev) => ({ ...prev, [name]: res }));
      if (res.ok) {
        toast({
          title: `${t.remotes.connectionOk}: ${name}`,
          description: `Latência: ${res.latencyMs} ms`,
          variant: 'success',
        });
        void loadData();
      } else {
        toast({
          title: `${t.remotes.connectionFailed}: ${name}`,
          description: res.error,
          variant: 'error',
        });
      }
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao testar.', variant: 'error' });
    } finally {
      setTestingName(null);
    }
  };

  const handleDelete = async () => {
    if (!deletingRemote || isOffline) return;
    setDeleting(true);
    try {
      await api.deleteRemote(deletingRemote.name);
      toast({ title: `Nuvem "${deletingRemote.name}" removida.`, variant: 'success' });
      setDeletingRemote(null);
      await loadData();
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Erro ao remover nuvem.',
        variant: 'error',
      });
    } finally {
      setDeleting(false);
    }
  };

  const findProviderColor = (remote: RemoteInfo) => {
    const match = providers.find(
      (p) =>
        p.rcloneType === remote.type &&
        (!p.defaultParams?.provider ||
          p.defaultParams.provider.toLowerCase() === remote.provider.toLowerCase())
    );
    return match?.color || '#10b981';
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
              {t.remotes.title}
            </h1>
            {revalidating && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--text-muted)]">
                <Loader2 className="h-3 w-3 animate-spin" />
                atualizando…
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{t.remotes.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              title="Grade"
              className={cn(
                'rounded px-2 py-1 text-xs transition-colors cursor-pointer',
                viewMode === 'cards'
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              title="Tabela"
              className={cn(
                'rounded px-2 py-1 text-xs transition-colors cursor-pointer',
                viewMode === 'table'
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              )}
            >
              <ListIcon className="h-3.5 w-3.5" />
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            disabled={isOffline}
            title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.common.refresh}
            onClick={() => void loadData()}
            loading={loading || revalidating}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {t.common.refresh}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={isOffline}
            title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.remotes.importConf}
            onClick={() => setImportOpen(true)}
          >
            <Upload className="h-3.5 w-3.5" />
            {t.remotes.importConf}
          </Button>
          <Button
            size="sm"
            disabled={isOffline}
            title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.remotes.addCloud}
            onClick={() => {
              setEditingRemote(null);
              setWizardOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            {t.remotes.addCloud}
          </Button>
        </div>
      </div>

      {/* Hairline Telemetry Strip */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--border-subtle)] lg:grid-cols-4">
        <div className="bg-[var(--bg-surface)] px-4 py-3.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            Nuvens Conectadas
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums">
              {remotes.length}
            </span>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">remotes</span>
          </div>
        </div>

        <div className="bg-[var(--bg-surface)] px-4 py-3.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            Capacidade Consolidada
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums">
              {totals.totalCapacity > 0 ? formatBytes(totals.totalCapacity) : '—'}
            </span>
            {totals.reportingCount > 0 && (
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                ({totals.reportingCount} com cota)
              </span>
            )}
          </div>
        </div>

        <div className="bg-[var(--bg-surface)] px-4 py-3.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            Espaço Utilizado
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums">
              {totals.totalCapacity > 0 ? formatBytes(totals.totalUsed) : '—'}
            </span>
            {totals.totalCapacity > 0 && (
              <span className="font-mono text-[11px] text-[var(--signal-ok)] tabular-nums">
                {totals.pct}%
              </span>
            )}
          </div>
        </div>

        <div className="bg-[var(--bg-surface)] px-4 py-3.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            Throughput Atual
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="inline-flex items-center gap-1.5 text-2xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums">
              {aggregateSpeed > 0 && !isOffline && (
                <Zap className="h-4 w-4 text-[var(--signal-ok)]" />
              )}
              {isOffline ? '—' : formatSpeed(aggregateSpeed)}
            </span>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              {isOffline ? 'offline' : `${activeCount} na fila`}
            </span>
          </div>
        </div>
      </div>

      {/* Main Content */}
      {loading && remotes.length === 0 ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Card key={i} className="h-44 animate-pulse p-5">
              <div className="h-4 w-1/3 rounded bg-[var(--bg-hover)]" />
              <div className="mt-6 h-2 w-full rounded bg-[var(--bg-subtle)]" />
              <div className="mt-2 h-2 w-2/3 rounded bg-[var(--bg-subtle)]" />
            </Card>
          ))}
        </div>
      ) : remotes.length === 0 ? (
        <Card className="flex flex-col items-center justify-center px-6 py-16 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            <Cloud className="h-6 w-6" />
          </div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {isOffline ? 'Nenhuma nuvem salva no cache offline' : t.remotes.emptyTitle}
          </h2>
          <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">
            {isOffline
              ? 'Conecte-se ao servidor ao menos uma vez para sincronizar suas nuvens e listagens.'
              : t.remotes.emptyDesc}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button
              size="sm"
              disabled={isOffline}
              title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.remotes.addCloud}
              onClick={() => {
                setEditingRemote(null);
                setWizardOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              {t.remotes.addCloud}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={isOffline}
              title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.remotes.importConf}
              onClick={() => setImportOpen(true)}
            >
              <Upload className="h-3.5 w-3.5" />
              {t.remotes.importConf}
            </Button>
          </div>
        </Card>
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {remotes.map((remote) => {
            const color = findProviderColor(remote);
            const about = remote.about;
            const total = about?.total ?? 0;
            const used = about?.used ?? 0;
            const free = about?.free;
            const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
            const barColor = pct >= 90 ? 'red' : pct >= 75 ? 'amber' : 'green';
            const testRes = testResults[remote.name];

            return (
              <Card
                key={remote.name}
                className="group flex flex-col justify-between p-4 hover:border-[var(--border-strong)]"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-white/10 text-white"
                        style={{ backgroundColor: color }}
                      >
                        {remote.type === 'local' ? (
                          <HardDrive className="h-4 w-4" />
                        ) : (
                          <Cloud className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                            {remote.name}
                          </h3>
                          <StatusDot
                            state={
                              isOffline
                                ? 'warn'
                                : testRes
                                  ? testRes.ok
                                    ? 'ok'
                                    : 'error'
                                  : about?.supported
                                    ? 'ok'
                                    : 'idle'
                            }
                          />
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <Badge variant="neutral" className="font-mono text-[10px] uppercase">
                            {remote.provider}
                          </Badge>
                          {testRes && !isOffline && (
                            <Badge variant={testRes.ok ? 'green' : 'red'} className="font-mono">
                              {testRes.ok ? `${testRes.latencyMs}ms` : 'Erro'}
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100">
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={isOffline}
                        title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.common.edit}
                        onClick={() => {
                          setEditingRemote(remote);
                          setWizardOpen(true);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={isOffline}
                        title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.common.delete}
                        onClick={() => setDeletingRemote(remote)}
                        className="enabled:hover:text-red-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  {/* Quota readout */}
                  <div className="mt-4">
                    {about?.supported && total > 0 ? (
                      <div className="space-y-2">
                        <div className="flex items-baseline justify-between font-mono text-xs">
                          <span className="text-[var(--text-primary)] tabular-nums">
                            {formatBytes(used)}
                            <span className="text-[var(--text-muted)]">
                              {' '}
                              / {formatBytes(total)}
                            </span>
                          </span>
                          <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                            {pct}%
                          </span>
                        </div>
                        <ProgressBar value={pct} color={barColor} />
                        <div className="flex justify-between font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                          <span>
                            {t.remotes.free}: {formatBytes(free)}
                          </span>
                          <span>{remote.type}:</span>
                        </div>
                      </div>
                    ) : about?.supported && used > 0 ? (
                      <div className="rounded-md bg-[var(--bg-subtle)] px-3 py-2 font-mono text-xs text-[var(--text-secondary)]">
                        {t.remotes.used}:{' '}
                        <strong className="text-[var(--text-primary)]">{formatBytes(used)}</strong>
                      </div>
                    ) : (
                      <div className="rounded-md bg-[var(--bg-subtle)] px-3 py-2 text-[11px] text-[var(--text-muted)]">
                        {t.remotes.quotaUnsupported}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="flex-1 justify-between"
                    onClick={() => onOpenExplorer(remote.name)}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <FolderOpen className="h-3.5 w-3.5" />
                      {t.remotes.openFiles}
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isOffline}
                    title={isOffline ? OFFLINE_ACTION_TOOLTIP : 'Testar conexão'}
                    loading={testingName === remote.name}
                    onClick={() => void handleTest(remote.name)}
                  >
                    <PlugZap className="h-3.5 w-3.5" />
                    Testar
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        /* Data Table view */
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-2.5">Nuvem</th>
                  <th className="px-4 py-2.5">Provedor</th>
                  <th className="px-4 py-2.5">Armazenamento</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {remotes.map((remote) => {
                  const about = remote.about;
                  const total = about?.total ?? 0;
                  const used = about?.used ?? 0;
                  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
                  const testRes = testResults[remote.name];
                  return (
                    <tr
                      key={remote.name}
                      className="transition-colors hover:bg-[var(--bg-subtle)]/50"
                    >
                      <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                        {remote.name}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="neutral" className="font-mono text-[10px] uppercase">
                          {remote.provider}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-[var(--text-secondary)] tabular-nums">
                        {about?.supported && total > 0
                          ? `${formatBytes(used)} / ${formatBytes(total)} (${pct}%)`
                          : '—'}
                      </td>
                      <td className="px-4 py-3">
                        {isOffline ? (
                          <span className="inline-flex items-center gap-1.5 text-[var(--signal-warn)]">
                            <StatusDot state="warn" />
                            Cache offline
                          </span>
                        ) : testRes ? (
                          <Badge variant={testRes.ok ? 'green' : 'red'} className="font-mono">
                            {testRes.ok ? `OK · ${testRes.latencyMs}ms` : 'Erro'}
                          </Badge>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                            <StatusDot state={about?.supported ? 'ok' : 'idle'} />
                            {about?.supported ? 'Ativo' : 'Pronto'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() => onOpenExplorer(remote.name)}
                          >
                            Abrir
                          </Button>
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={isOffline}
                            title={isOffline ? OFFLINE_ACTION_TOOLTIP : 'Testar conexão'}
                            loading={testingName === remote.name}
                            onClick={() => void handleTest(remote.name)}
                          >
                            Testar
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            disabled={isOffline}
                            title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.common.edit}
                            onClick={() => {
                              setEditingRemote(remote);
                              setWizardOpen(true);
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            disabled={isOffline}
                            title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.common.delete}
                            onClick={() => setDeletingRemote(remote)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <RemoteWizardModal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        providers={providers}
        editingRemote={editingRemote}
        onSaved={() => void loadData()}
      />

      <ImportConfigModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => void loadData()}
      />

      <ConfirmDialog
        open={Boolean(deletingRemote)}
        onClose={() => setDeletingRemote(null)}
        onConfirm={() => void handleDelete()}
        title={`${t.remotes.deleteConfirmTitle} (${deletingRemote?.name})`}
        description={t.remotes.deleteConfirmDesc}
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        danger
        loading={deleting}
      />
    </div>
  );
}
