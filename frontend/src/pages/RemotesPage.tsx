import React, { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  Upload,
  RefreshCw,
  FolderOpen,
  PlugZap,
  Pencil,
  Trash2,
  Cloud,
  CheckCircle2,
  XCircle,
  HardDrive,
} from 'lucide-react';
import { api } from '../lib/api';
import type { ProviderDefinition, RemoteInfo } from '../types';
import { useI18n } from '../i18n';
import { useToast } from '../contexts/ToastContext';
import { formatBytes } from '../lib/format';
import { Button, Card, Badge, ProgressBar, ConfirmDialog } from '../components/ui';
import { RemoteWizardModal } from '../components/remotes/RemoteWizardModal';
import { ImportConfigModal } from '../components/remotes/ImportConfigModal';

interface RemotesPageProps {
  onOpenExplorer: (remoteName: string) => void;
}

export function RemotesPage({ onOpenExplorer }: RemotesPageProps) {
  const { t } = useI18n();
  const { toast } = useToast();

  const [remotes, setRemotes] = useState<RemoteInfo[]>([]);
  const [providers, setProviders] = useState<ProviderDefinition[]>([]);
  const [loading, setLoading] = useState(true);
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
    setLoading(true);
    try {
      const [provRes, remRes] = await Promise.all([
        api.getProviders(),
        api.listRemotes(true),
      ]);
      setProviders(provRes.providers);
      setRemotes(remRes.remotes);
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Erro ao carregar nuvens.',
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleTest = async (name: string) => {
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
    if (!deletingRemote) return;
    setDeleting(true);
    try {
      await api.deleteRemote(deletingRemote.name);
      toast({ title: `Nuvem "${deletingRemote.name}" removida.`, variant: 'success' });
      setDeletingRemote(null);
      await loadData();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao remover nuvem.', variant: 'error' });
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
    return match?.color || '#3b82f6';
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {t.remotes.title}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{t.remotes.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadData()} loading={loading}>
            <RefreshCw className="h-4 w-4" />
            {t.common.refresh}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
            <Upload className="h-4 w-4" />
            {t.remotes.importConf}
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setEditingRemote(null);
              setWizardOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            {t.remotes.addCloud}
          </Button>
        </div>
      </div>

      {loading && remotes.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Card key={i} className="h-48 animate-pulse p-5">
              <div className="h-5 w-1/2 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="mt-4 h-3 w-full rounded bg-slate-100 dark:bg-slate-800" />
              <div className="mt-2 h-3 w-2/3 rounded bg-slate-100 dark:bg-slate-800" />
            </Card>
          ))}
        </div>
      ) : remotes.length === 0 ? (
        <Card className="flex flex-col items-center justify-center px-6 py-16 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
            <Cloud className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            {t.remotes.emptyTitle}
          </h2>
          <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
            {t.remotes.emptyDesc}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2.5">
            <Button
              onClick={() => {
                setEditingRemote(null);
                setWizardOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              {t.remotes.addCloud}
            </Button>
            <Button variant="outline" onClick={() => setImportOpen(true)}>
              <Upload className="h-4 w-4" />
              {t.remotes.importConf}
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {remotes.map((remote) => {
            const color = findProviderColor(remote);
            const about = remote.about;
            const total = about?.total ?? 0;
            const used = about?.used ?? 0;
            const free = about?.free;
            const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
            const barColor = pct >= 90 ? 'red' : pct >= 75 ? 'amber' : 'blue';
            const testRes = testResults[remote.name];

            return (
              <Card key={remote.name} className="flex flex-col justify-between p-5 transition-shadow hover:shadow-md">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
                        style={{ backgroundColor: color }}
                      >
                        {remote.type === 'local' ? (
                          <HardDrive className="h-5 w-5" />
                        ) : (
                          <Cloud className="h-5 w-5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <h3 className="truncate text-base font-semibold text-slate-900 dark:text-white">
                          {remote.name}
                        </h3>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <Badge variant="neutral" className="uppercase text-[10px]">
                            {remote.provider}
                          </Badge>
                          {testRes &&
                            (testRes.ok ? (
                              <Badge variant="green">
                                <CheckCircle2 className="h-3 w-3" />
                                {testRes.latencyMs}ms
                              </Badge>
                            ) : (
                              <Badge variant="red">
                                <XCircle className="h-3 w-3" />
                                Erro
                              </Badge>
                            ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        title={t.common.edit}
                        onClick={() => {
                          setEditingRemote(remote);
                          setWizardOpen(true);
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title={t.common.delete}
                        onClick={() => setDeletingRemote(remote)}
                        className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  {/* Storage quota section */}
                  <div className="mt-5">
                    {about?.supported && total > 0 ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                            {formatBytes(used)} / {formatBytes(total)}
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                            {pct}%
                          </span>
                        </div>
                        <ProgressBar value={pct} color={barColor} />
                        <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>
                            {t.remotes.used}: {formatBytes(used)}
                          </span>
                          <span>
                            {t.remotes.free}: {formatBytes(free)}
                          </span>
                        </div>
                      </div>
                    ) : about?.supported && used > 0 ? (
                      <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                        {t.remotes.used}: <strong className="tabular-nums">{formatBytes(used)}</strong>
                      </div>
                    ) : (
                      <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                        {t.remotes.quotaUnsupported}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-5 flex items-center gap-2 border-t border-slate-100 pt-3.5 dark:border-slate-800">
                  <Button
                    size="sm"
                    className="flex-1"
                    onClick={() => onOpenExplorer(remote.name)}
                  >
                    <FolderOpen className="h-4 w-4" />
                    {t.remotes.openFiles}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    loading={testingName === remote.name}
                    onClick={() => void handleTest(remote.name)}
                  >
                    <PlugZap className="h-4 w-4" />
                    {t.remotes.testConnection}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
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
