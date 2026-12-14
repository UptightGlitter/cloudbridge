import React, { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  CalendarClock,
  Play,
  History,
  Pencil,
  Trash2,
  ArrowRight,
  Clock,
} from 'lucide-react';
import { api } from '../lib/api';
import type { RemoteInfo, Schedule } from '../types';
import { useI18n } from '../i18n';
import { useToast } from '../contexts/ToastContext';
import { formatDateTime, formatRemotePath } from '../lib/format';
import { Badge, Button, Card, ConfirmDialog, Switch } from '../components/ui';
import { ScheduleModal } from '../components/schedules/ScheduleModal';
import { ScheduleHistoryModal } from '../components/schedules/ScheduleHistoryModal';

interface SchedulesPageProps {
  onGoToQueue: () => void;
}

export function SchedulesPage({ onGoToQueue }: SchedulesPageProps) {
  const { t, language } = useI18n();
  const { toast } = useToast();

  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [remotes, setRemotes] = useState<RemoteInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Schedule | null>(null);
  const [historyTarget, setHistoryTarget] = useState<Schedule | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Schedule | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [schedRes, remRes] = await Promise.all([api.listSchedules(), api.listRemotes(false)]);
      setSchedules(schedRes.schedules);
      setRemotes(remRes.remotes);
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao carregar agendamentos.', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleToggle = async (s: Schedule) => {
    try {
      await api.updateSchedule(s.id, { enabled: !s.enabled });
      await loadAll();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao atualizar.', variant: 'error' });
    }
  };

  const handleRunNow = async (s: Schedule) => {
    try {
      await api.runScheduleNow(s.id);
      toast({ title: `Execução iniciada: ${s.name}`, variant: 'success' });
      onGoToQueue();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao executar.', variant: 'error' });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteSchedule(deleteTarget.id);
      toast({ title: 'Agendamento excluído.', variant: 'success' });
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao excluir.', variant: 'error' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {t.schedules.title}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{t.schedules.subtitle}</p>
        </div>

        <Button
          size="sm"
          onClick={() => {
            setEditing(null);
            setModalOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          {t.schedules.newSchedule}
        </Button>
      </div>

      {!loading && schedules.length === 0 ? (
        <Card className="flex flex-col items-center justify-center py-16 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
            <CalendarClock className="h-6 w-6" />
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t.schedules.empty}</p>
          <Button
            size="sm"
            className="mt-4"
            onClick={() => {
              setEditing(null);
              setModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            {t.schedules.newSchedule}
          </Button>
        </Card>
      ) : (
        <div className="space-y-3">
          {schedules.map((s) => (
            <Card key={s.id} className="p-4 sm:p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Switch checked={s.enabled} onChange={() => void handleToggle(s)} />
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">{s.name}</h3>
                    <Badge variant={s.enabled ? 'green' : 'neutral'}>
                      {s.enabled ? t.schedules.enabled : t.schedules.paused}
                    </Badge>
                    <Badge variant="purple" className="uppercase text-[10px]">
                      {s.mode}
                    </Badge>
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {s.cronExpression}
                    </code>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs text-slate-600 dark:text-slate-300">
                    <span>{formatRemotePath(s.srcRemote, s.srcPath)}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-blue-500" />
                    <span>{formatRemotePath(s.dstRemote, s.dstPath)}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="h-3.5 w-3.5" />
                      {t.schedules.nextRun}:{' '}
                      <strong className="text-slate-700 dark:text-slate-200">
                        {s.enabled ? formatDateTime(s.nextRunAt, language) : '—'}
                      </strong>
                    </span>
                    <span className="tabular-nums">
                      {t.schedules.lastRun}: {formatDateTime(s.lastRunAt, language)}
                      {s.lastStatus ? ` (${s.lastStatus})` : ''}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <Button size="xs" variant="outline" onClick={() => void handleRunNow(s)}>
                    <Play className="h-3.5 w-3.5 text-emerald-600" />
                    {t.schedules.runNow}
                  </Button>
                  <Button size="xs" variant="outline" onClick={() => setHistoryTarget(s)}>
                    <History className="h-3.5 w-3.5" />
                    {t.schedules.history}
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => {
                      setEditing(s);
                      setModalOpen(true);
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button size="icon" variant="ghost" onClick={() => setDeleteTarget(s)}>
                    <Trash2 className="h-4 w-4 text-slate-400 hover:text-red-500" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <ScheduleModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        remotes={remotes}
        editing={editing}
        onSaved={() => void loadAll()}
      />

      <ScheduleHistoryModal
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        schedule={historyTarget}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
        title="Excluir agendamento?"
        description={`O agendamento "${deleteTarget?.name}" deixará de ser executado automaticamente.`}
        confirmLabel="Excluir"
        danger
        loading={deleting}
      />
    </div>
  );
}
