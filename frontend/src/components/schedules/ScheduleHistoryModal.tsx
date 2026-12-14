import React, { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, Activity, Clock, Loader2 } from 'lucide-react';
import { api } from '../../lib/api';
import type { Schedule, ScheduleRun } from '../../types';
import { useI18n } from '../../i18n';
import { formatDateTime } from '../../lib/format';
import { Badge, Button, Modal } from '../ui';

interface ScheduleHistoryModalProps {
  open: boolean;
  onClose: () => void;
  schedule: Schedule | null;
}

export function ScheduleHistoryModal({ open, onClose, schedule }: ScheduleHistoryModalProps) {
  const { language } = useI18n();
  const [runs, setRuns] = useState<ScheduleRun[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !schedule) return;
    setLoading(true);
    api
      .listScheduleRuns(schedule.id)
      .then((res) => setRuns(res.runs))
      .catch(() => setRuns([]))
      .finally(() => setLoading(false));
  }, [open, schedule]);

  if (!schedule) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Histórico: ${schedule.name}`}
      description={`Cron: ${schedule.cronExpression} (${schedule.timezone})`}
      footer={
        <Button variant="outline" onClick={onClose}>
          Fechar
        </Button>
      }
    >
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--text-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Carregando execuções...
        </div>
      ) : runs.length === 0 ? (
        <div className="py-10 text-center text-sm text-[var(--text-muted)]">
          Este agendamento ainda não foi executado nenhuma vez.
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)]">
          {runs.map((run) => (
            <div key={run.id} className="flex flex-col gap-1.5 py-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {run.status === 'completed' ? (
                    <Badge variant="green">
                      <CheckCircle2 className="h-3 w-3" />
                      Concluída
                    </Badge>
                  ) : run.status === 'running' ? (
                    <Badge variant="blue">
                      <Activity className="h-3 w-3 animate-pulse" />
                      Em andamento
                    </Badge>
                  ) : (
                    <Badge variant="red">
                      <XCircle className="h-3 w-3" />
                      {run.status === 'canceled' ? 'Cancelada' : 'Falhou'}
                    </Badge>
                  )}
                  <span className="inline-flex items-center gap-1 font-mono text-[var(--text-muted)] tabular-nums">
                    <Clock className="h-3 w-3" />
                    {formatDateTime(run.startedAt, language)}
                  </span>
                </div>
                {run.summary && <span className="text-[var(--text-secondary)]">{run.summary}</span>}
              </div>
              {run.errorMessage && (
                <p className="rounded-md border border-[var(--signal-danger)]/30 bg-[var(--signal-danger-bg)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--signal-danger)]">
                  {run.errorMessage}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
