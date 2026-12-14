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
  Zap,
  TrendingUp,
  Play,
  Flag,
  Timer,
} from 'lucide-react';
import { useEvents } from '../contexts/EventsContext';
import { useI18n } from '../i18n';
import { useToast } from '../contexts/ToastContext';
import { api } from '../lib/api';
import {
  formatBytes,
  formatDateTime,
  formatDateTimeWithSeconds,
  formatDuration,
  formatEta,
  formatRemotePath,
  formatSpeed,
} from '../lib/format';
import type { JobStatus, TransferJob } from '../types';
import { Badge, Button, Card, ProgressBar, SpeedSparkline, StatusDot } from '../components/ui';
import { cn } from '../lib/utils';

type FilterTab = 'all' | 'running' | 'queued' | 'completed' | 'failed';

export function QueuePage() {
  const { jobs, aggregateSpeed, peakSpeed, speedHistory, runningCount, refreshJobs } = useEvents();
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

  const avgActiveSpeed = useMemo(() => {
    const nonZero = speedHistory.filter((s) => s > 0);
    if (nonZero.length === 0) return 0;
    return nonZero.reduce((a, b) => a + b, 0) / nonZero.length;
  }, [speedHistory]);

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
        <Badge variant="green">
          <StatusDot state="ok" pulse />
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
        <Badge variant="neutral">
          <CheckCircle2 className="h-3 w-3 text-[var(--signal-ok)]" />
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            {t.queue.title}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{t.queue.subtitle}</p>
        </div>

        <Button
          variant="outline"
          size="sm"
          loading={clearing}
          disabled={counts.completed + counts.failed === 0}
          onClick={() => void handleClearFinished()}
        >
          <Trash2 className="h-3.5 w-3.5" />
          {t.queue.clearHistory}
        </Button>
      </div>

      {/* CortexUI Real-Time Throughput Console */}
      <Card className="overflow-hidden">
        <div className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          <div className="grid grid-cols-3 divide-x divide-[var(--border-subtle)] lg:col-span-5">
            <div className="p-4">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                <Zap className="h-3 w-3 text-[var(--signal-ok)]" />
                Atual
              </div>
              <div className="mt-1.5 font-mono text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                {formatSpeed(aggregateSpeed)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                {runningCount} ativa(s)
              </div>
            </div>

            <div className="p-4">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                <TrendingUp className="h-3 w-3 text-[var(--signal-info)]" />
                Pico
              </div>
              <div className="mt-1.5 font-mono text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                {formatSpeed(peakSpeed)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">sessão</div>
            </div>

            <div className="p-4">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                <Gauge className="h-3 w-3 text-[var(--text-muted)]" />
                Média
              </div>
              <div className="mt-1.5 font-mono text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                {formatSpeed(avgActiveSpeed)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">últimos 48s</div>
            </div>
          </div>

          <div className="flex flex-col justify-between bg-[var(--bg-canvas)]/60 p-4 lg:col-span-7">
            <div className="mb-1 flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              <span>Throughput em Tempo Real (SSE)</span>
              <span>janela 48s</span>
            </div>
            <SpeedSparkline data={speedHistory} height={46} />
          </div>
        </div>
      </Card>

      {/* Segmented Filter Bar */}
      <div className="flex flex-wrap gap-1 border-b border-[var(--border-subtle)] pb-2">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              'inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
              tab === item.id
                ? 'bg-[var(--accent-ink)] text-[var(--accent-ink-fg)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            )}
          >
            {item.label}
            <span
              className={cn(
                'rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums',
                tab === item.id
                  ? 'bg-black/20 dark:bg-black/20'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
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
          <Activity className="mb-3 h-8 w-8 text-[var(--text-muted)]" />
          <p className="text-xs text-[var(--text-secondary)]">{t.queue.empty}</p>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((job) => {
            const logExpanded = expandedLogs.has(job.id);
            const barColor =
              job.status === 'completed'
                ? 'green'
                : job.status === 'failed'
                  ? 'red'
                  : job.status === 'canceled'
                    ? 'amber'
                    : 'green';

            return (
              <Card key={job.id} className="p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {renderStatusBadge(job.status)}
                      <Badge variant="purple" className="uppercase text-[10px]">
                        {job.mode}
                      </Badge>
                      {job.options.transfers && (
                        <Badge variant="neutral" className="font-mono text-[10px]">
                          {job.options.transfers} streams
                        </Badge>
                      )}
                      {job.items && job.items.length > 0 && (
                        <Badge variant="neutral">{job.items.length} item(ns)</Badge>
                      )}
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        {formatDateTime(job.createdAt, language)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs text-[var(--text-primary)]">
                      <span className="break-all">{formatRemotePath(job.srcRemote, job.srcPath)}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--signal-ok)]" />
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
                        <Trash2 className="h-3.5 w-3.5 text-[var(--text-muted)] hover:text-red-500" />
                      </Button>
                    )}
                  </div>
                </div>

                {/* Progress & Metrics */}
                <div className="mt-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                    <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                      {job.progress.toFixed(1)}%
                    </span>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[var(--text-secondary)] tabular-nums">
                      {job.status === 'running' ? (
                        <span className="inline-flex items-center gap-1 text-[var(--text-primary)]">
                          <Zap className="h-3.5 w-3.5 text-[var(--signal-ok)]" />
                          {formatSpeed(job.speed)}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[var(--text-primary)]">
                          <Gauge className="h-3.5 w-3.5 text-[var(--signal-ok)]" />
                          Média: {formatSpeed(job.avgSpeed)}
                        </span>
                      )}
                      {job.status === 'running' && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                          ETA {formatEta(job.eta)}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <FileCheck2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        {job.transfersDone}
                        {job.transfersTotal > 0 ? `/${job.transfersTotal}` : ''} arq.
                      </span>
                      <span>
                        {formatBytes(job.bytesTransferred)}
                        {job.bytesTotal > 0 ? ` / ${formatBytes(job.bytesTotal)}` : ''}
                      </span>
                    </div>
                  </div>

                  <ProgressBar value={job.progress} color={barColor} />

                  {/* Per-Job Timing & Average Throughput Strip */}
                  <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--border-subtle)] sm:grid-cols-4">
                    <div className="bg-[var(--bg-canvas)]/70 px-2.5 py-2">
                      <div className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        <Play className="h-2.5 w-2.5 text-[var(--signal-info)]" />
                        Início
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] font-medium text-[var(--text-primary)] tabular-nums">
                        {job.startedAt
                          ? formatDateTimeWithSeconds(job.startedAt, language)
                          : 'Aguardando'}
                      </div>
                    </div>

                    <div className="bg-[var(--bg-canvas)]/70 px-2.5 py-2">
                      <div className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        <Flag className="h-2.5 w-2.5 text-[var(--text-muted)]" />
                        Término
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] font-medium text-[var(--text-primary)] tabular-nums">
                        {job.finishedAt
                          ? formatDateTimeWithSeconds(job.finishedAt, language)
                          : job.status === 'running'
                            ? 'Em andamento'
                            : '—'}
                      </div>
                    </div>

                    <div className="bg-[var(--bg-canvas)]/70 px-2.5 py-2">
                      <div className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        <Timer className="h-2.5 w-2.5 text-[var(--text-muted)]" />
                        Duração
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] font-medium text-[var(--text-primary)] tabular-nums">
                        {formatDuration(job.startedAt, job.finishedAt)}
                      </div>
                    </div>

                    <div className="bg-[var(--bg-canvas)]/70 px-2.5 py-2">
                      <div className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        <Gauge className="h-2.5 w-2.5 text-[var(--signal-ok)]" />
                        Vel. Média
                      </div>
                      <div
                        className={cn(
                          'mt-0.5 font-mono text-[11px] font-semibold tabular-nums',
                          job.avgSpeed > 0 ? 'text-[var(--signal-ok)]' : 'text-[var(--text-muted)]'
                        )}
                      >
                        {job.avgSpeed > 0 ? formatSpeed(job.avgSpeed) : '—'}
                      </div>
                    </div>
                  </div>

                  {/* Currently transferring active streams */}
                  {job.status === 'running' && job.currentFiles.length > 0 && (
                    <div className="mt-2 space-y-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-[11px]">
                      {job.currentFiles.slice(0, 5).map((cf) => (
                        <div key={cf.name} className="space-y-1">
                          <div className="flex items-center justify-between gap-3 font-mono">
                            <span className="truncate text-[var(--text-secondary)]">{cf.name}</span>
                            <span className="shrink-0 text-[var(--text-muted)] tabular-nums">
                              {cf.percentage}% · {formatSpeed(cf.speed)}
                            </span>
                          </div>
                          <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                            <div
                              className="h-full bg-emerald-500/80 transition-all duration-300"
                              style={{ width: `${Math.min(100, cf.percentage)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Error log console */}
                  {job.errorLog && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => toggleLog(job.id)}
                        className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-[var(--signal-danger)] hover:underline cursor-pointer"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {t.queue.errorLog} ({job.errorsCount || 1})
                        {logExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </button>
                      {logExpanded && (
                        <pre className="mt-2 max-h-40 overflow-auto rounded-md border border-red-500/25 bg-[var(--signal-danger-bg)] p-3 font-mono text-[11px] text-[var(--signal-danger)]">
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
