import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  XCircle,
  Clock,
  StopCircle,
  RotateCcw,
  Trash2,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Gauge,
  FileCheck2,
} from 'lucide-react';
import { useEvents } from '../contexts/EventsContext';
import { useI18n } from '../i18n';
import { useToast } from '../contexts/ToastContext';
import { api } from '../lib/api';
import { formatBytes, formatDateTime, formatEta, formatRemotePath, formatSpeed } from '../lib/format';
import type { JobStatus, TransferJob } from '../types';
import { Badge, Button, Card, ProgressBar } from '../components/ui';
import { cn } from '../lib/utils';

type FilterTab = 'all' | 'running' | 'queued' | 'completed' | 'failed';

export function QueuePage() {
  const { jobs, refreshJobs } = useEvents();
  const { t, language } = useI18n();
  const { toast } = useToast();

  const [tab, setTab] = useState<FilterTab>('all');
  const [expandedLogs, setExpandedLogs] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);

  const filtered = useMemo(() => {
    if (tab === 'all') return jobs;
    if (tab === 'failed') return jobs.filter((j) => j.status === 'failed' || j.status === 'canceled');
    return jobs.filter((j) => j.status === tab);
  }, [jobs, tab]);

  const counts = useMemo(
    () => ({
      all: jobs.length,
      running: jobs.filter((j) => j.status === 'running').length,
      queued: jobs.filter((j) => j.status === 'queued').length,
      completed: jobs.filter((j) => j.status === 'completed').length,
      failed: jobs.filter((j) => j.status === 'failed' || j.status === 'canceled').length,
    }),
    [jobs]
  );

  const toggleLog = (id: string) => {
    setExpandedLogs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCancel = async (job: TransferJob) => {
    setBusyId(job.id);
    try {
      await api.cancelJob(job.id);
      toast({ title: 'Tarefa cancelada.', variant: 'info' });
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao cancelar.', variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRetry = async (job: TransferJob) => {
    setBusyId(job.id);
    try {
      await api.retryJob(job.id);
      toast({ title: 'Tarefa reenfileirada!', variant: 'success' });
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao tentar novamente.', variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (job: TransferJob) => {
    setBusyId(job.id);
    try {
      await api.deleteJob(job.id);
      await refreshJobs();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao remover registro.', variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handleClearFinished = async () => {
    setClearing(true);
    try {
      const res = await api.clearFinishedJobs();
      await refreshJobs();
      toast({ title: `${res.deleted} registro(s) removido(s) do histórico.`, variant: 'info' });
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao limpar histórico.', variant: 'error' });
    } finally {
      setClearing(false);
    }
  };

  const renderStatusBadge = (status: JobStatus) => {
    if (status === 'running') {
      return (
        <Badge variant="blue">
          <Activity className="h-3 w-3 animate-pulse" />
          {t.queue.running}
        </Badge>
      );
    }
    if (status === 'queued') {
      return (
        <Badge variant="amber">
          <Clock className="h-3 w-3" />
          {t.queue.queued}
        </Badge>
      );
    }
    if (status === 'completed') {
      return (
        <Badge variant="green">
          <CheckCircle2 className="h-3 w-3" />
          {t.queue.completed}
        </Badge>
      );
    }
    if (status === 'canceled') {
      return (
        <Badge variant="neutral">
          <StopCircle className="h-3 w-3" />
          {t.queue.canceled}
        </Badge>
      );
    }
    return (
      <Badge variant="red">
        <XCircle className="h-3 w-3" />
        {t.queue.failed}
      </Badge>
    );
  };

  const tabs: Array<{ id: FilterTab; label: string }> = [
    { id: 'all', label: t.queue.all },
    { id: 'running', label: t.queue.running },
    { id: 'queued', label: t.queue.queued },
    { id: 'completed', label: t.queue.completed },
    { id: 'failed', label: t.queue.failed },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {t.queue.title}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{t.queue.subtitle}</p>
        </div>

        <Button
          variant="outline"
          size="sm"
          loading={clearing}
          disabled={counts.completed + counts.failed === 0}
          onClick={() => void handleClearFinished()}
        >
          <Trash2 className="h-4 w-4" />
          {t.queue.clearHistory}
        </Button>
      </div>

      {/* Filter pills */}
      <div className="flex flex-wrap gap-1.5">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              'inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer',
              tab === item.id
                ? 'bg-blue-600 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            )}
          >
            {item.label}
            <span
              className={cn(
                'rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                tab === item.id ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              )}
            >
              {counts[item.id]}
            </span>
          </button>
        ))}
      </div>

      {/* Jobs list */}
      {filtered.length === 0 ? (
        <Card className="flex flex-col items-center justify-center py-16 text-center">
          <Activity className="mb-3 h-10 w-10 text-slate-300 dark:text-slate-700" />
          <p className="text-sm text-slate-500 dark:text-slate-400">{t.queue.empty}</p>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((job) => {
            const logExpanded = expandedLogs.has(job.id);
            const barColor =
              job.status === 'completed'
                ? 'green'
                : job.status === 'failed'
                  ? 'red'
                  : job.status === 'canceled'
                    ? 'amber'
                    : 'blue';

            return (
              <Card key={job.id} className="p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {renderStatusBadge(job.status)}
                      <Badge variant="purple" className="uppercase text-[10px]">
                        {job.mode}
                      </Badge>
                      {job.items && job.items.length > 0 && (
                        <Badge variant="neutral">{job.items.length} item(ns)</Badge>
                      )}
                      <span className="text-[11px] text-slate-400">
                        {formatDateTime(job.createdAt, language)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs text-slate-800 dark:text-slate-100">
                      <span className="break-all">{formatRemotePath(job.srcRemote, job.srcPath)}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-blue-500" />
                      <span className="break-all">{formatRemotePath(job.dstRemote, job.dstPath)}</span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {(job.status === 'running' || job.status === 'queued') && (
                      <Button
                        size="xs"
                        variant="outline"
                        loading={busyId === job.id}
                        onClick={() => void handleCancel(job)}
                      >
                        <StopCircle className="h-3.5 w-3.5 text-red-500" />
                        {t.queue.cancelJob}
                      </Button>
                    )}
                    {(job.status === 'failed' || job.status === 'canceled') && (
                      <Button
                        size="xs"
                        variant="outline"
                        loading={busyId === job.id}
                        onClick={() => void handleRetry(job)}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {t.queue.retryJob}
                      </Button>
                    )}
                    {job.status !== 'running' && (
                      <Button
                        size="icon"
                        variant="ghost"
                        disabled={busyId === job.id}
                        onClick={() => void handleDelete(job)}
                        title="Remover do histórico"
                      >
                        <Trash2 className="h-4 w-4 text-slate-400 hover:text-red-500" />
                      </Button>
                    )}
                  </div>
                </div>

                {/* Progress & Metrics */}
                <div className="mt-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {job.progress.toFixed(1)}%
                    </span>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-500 dark:text-slate-400 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Gauge className="h-3.5 w-3.5" />
                        {formatSpeed(job.speed)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" />
                        {t.queue.eta}: {formatEta(job.eta)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <FileCheck2 className="h-3.5 w-3.5" />
                        {job.transfersDone}
                        {job.transfersTotal > 0 ? ` / ${job.transfersTotal}` : ''} {t.queue.files.toLowerCase()}
                      </span>
                      <span>
                        {formatBytes(job.bytesTransferred)}
                        {job.bytesTotal > 0 ? ` / ${formatBytes(job.bytesTotal)}` : ''}
                      </span>
                    </div>
                  </div>

                  <ProgressBar value={job.progress} color={barColor} />

                  {/* Currently transferring files */}
                  {job.status === 'running' && job.currentFiles.length > 0 && (
                    <div className="mt-2 space-y-1 rounded-lg bg-slate-50 p-2.5 text-[11px] dark:bg-slate-800/60">
                      {job.currentFiles.slice(0, 3).map((cf) => (
                        <div key={cf.name} className="flex items-center justify-between gap-3">
                          <span className="truncate font-mono text-slate-700 dark:text-slate-300">
                            {cf.name}
                          </span>
                          <span className="shrink-0 text-slate-500 tabular-nums">
                            {cf.percentage}% • {formatSpeed(cf.speed)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Error log accordion */}
                  {job.errorLog && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => toggleLog(job.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:underline dark:text-red-400 cursor-pointer"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {t.queue.errorLog} ({job.errorsCount || 1})
                        {logExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </button>
                      {logExpanded && (
                        <pre className="mt-2 max-h-40 overflow-auto rounded-lg border border-red-200 bg-red-50/70 p-3 font-mono text-[11px] text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                          {job.errorLog}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
