import React, { useEffect, useState } from 'react';
import { CalendarClock, AlertTriangle, Clock } from 'lucide-react';
import { api } from '../../lib/api';
import type { FrequencyType, RemoteInfo, Schedule, TransferMode } from '../../types';
import { useI18n } from '../../i18n';
import { useToast } from '../../contexts/ToastContext';
import { formatDateTime } from '../../lib/format';
import { Button, Input, Modal, Select, Switch } from '../ui';
import { cn } from '../../lib/utils';

interface ScheduleModalProps {
  open: boolean;
  onClose: () => void;
  remotes: RemoteInfo[];
  editing?: Schedule | null;
  onSaved: () => void;
}

const WEEKDAYS = [
  { id: '1', label: 'Seg' },
  { id: '2', label: 'Ter' },
  { id: '3', label: 'Qua' },
  { id: '4', label: 'Qui' },
  { id: '5', label: 'Sex' },
  { id: '6', label: 'Sáb' },
  { id: '0', label: 'Dom' },
];

export function ScheduleModal({ open, onClose, remotes, editing, onSaved }: ScheduleModalProps) {
  const { language } = useI18n();
  const { toast } = useToast();

  const [name, setName] = useState('');
  const [srcRemote, setSrcRemote] = useState('');
  const [srcPath, setSrcPath] = useState('');
  const [dstRemote, setDstRemote] = useState('');
  const [dstPath, setDstPath] = useState('');
  const [mode, setMode] = useState<TransferMode>('copy');

  const [freqType, setFreqType] = useState<FrequencyType>('daily');
  const [hour, setHour] = useState('03');
  const [minute, setMinute] = useState('00');
  const [weekdays, setWeekdays] = useState<string[]>(['1', '3', '5']);
  const [customCron, setCustomCron] = useState('0 3 * * *');
  const [enabled, setEnabled] = useState(true);

  const [transfers, setTransfers] = useState(8);
  const [bwlimit, setBwlimit] = useState('');
  const [ignoreExisting, setIgnoreExisting] = useState(false);
  const [checksum, setChecksum] = useState(false);

  const [nextRuns, setNextRuns] = useState<string[]>([]);
  const [cronError, setCronError] = useState('');
  const [saving, setSaving] = useState(false);

  const computedCron =
    freqType === 'daily'
      ? `${Number(minute) || 0} ${Number(hour) || 0} * * *`
      : freqType === 'weekly'
        ? `${Number(minute) || 0} ${Number(hour) || 0} * * ${weekdays.length ? weekdays.join(',') : '1'}`
        : customCron;

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setName(editing.name);
      setSrcRemote(editing.srcRemote);
      setSrcPath(editing.srcPath);
      setDstRemote(editing.dstRemote);
      setDstPath(editing.dstPath);
      setMode(editing.mode);
      setFreqType(editing.frequencyType || 'custom');
      setCustomCron(editing.cronExpression);
      const fc = editing.frequencyConfig || {};
      setHour(typeof fc.hour === 'string' ? fc.hour : '03');
      setMinute(typeof fc.minute === 'string' ? fc.minute : '00');
      setWeekdays(Array.isArray(fc.weekdays) ? (fc.weekdays as string[]) : ['1', '3', '5']);
      setEnabled(editing.enabled);
      setTransfers(editing.options.transfers ?? 8);
      setBwlimit(editing.options.bwlimit ?? '');
      setIgnoreExisting(Boolean(editing.options.ignoreExisting));
      setChecksum(Boolean(editing.options.checksum));
    } else {
      setName('');
      setSrcRemote(remotes[0]?.name || '');
      setSrcPath('');
      setDstRemote(remotes[1]?.name || remotes[0]?.name || '');
      setDstPath('');
      setMode('copy');
      setFreqType('daily');
      setHour('03');
      setMinute('00');
      setWeekdays(['1', '3', '5']);
      setCustomCron('0 3 * * *');
      setEnabled(true);
      setTransfers(8);
      setBwlimit('');
      setIgnoreExisting(false);
      setChecksum(false);
    }
  }, [open, editing, remotes]);

  // Live preview next execution times whenever cron changes
  useEffect(() => {
    if (!open || !computedCron.trim()) return;
    const timer = setTimeout(() => {
      api
        .previewCron(computedCron)
        .then((res) => {
          setNextRuns(res.nextRuns);
          setCronError('');
        })
        .catch((err) => {
          setNextRuns([]);
          setCronError(err instanceof Error ? err.message : 'Cron inválido');
        });
    }, 300);
    return () => clearTimeout(timer);
  }, [open, computedCron]);

  const toggleDay = (id: string) => {
    setWeekdays((prev) => (prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !srcRemote || !dstRemote) {
      toast({ title: 'Preencha nome, origem e destino.', variant: 'warning' });
      return;
    }
    setSaving(true);
    const payload = {
      name: name.trim(),
      enabled,
      cronExpression: computedCron,
      frequencyType: freqType,
      frequencyConfig: { hour, minute, weekdays },
      mode,
      srcRemote,
      srcPath,
      dstRemote,
      dstPath,
      options: {
        transfers: Number(transfers) || 8,
        bwlimit: bwlimit.trim() || undefined,
        ignoreExisting,
        checksum,
      },
    };
    try {
      if (editing) {
        await api.updateSchedule(editing.id, payload);
        toast({ title: 'Agendamento atualizado!', variant: 'success' });
      } else {
        await api.createSchedule(payload);
        toast({ title: 'Agendamento criado!', variant: 'success' });
      }
      onSaved();
      onClose();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao salvar agendamento.', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? 'Editar Agendamento' : 'Novo Agendamento Recorrente'}
      description="Defina a frequência, as nuvens e o modo de transferência automática."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="schedule-form" loading={saving} disabled={Boolean(cronError)}>
            Salvar Agendamento
          </Button>
        </>
      }
    >
      <form id="schedule-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Nome do Agendamento *
            </label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Backup diário Google Drive → S3"
              required
            />
          </div>
          <div className="pt-5">
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <Switch checked={enabled} onChange={setEnabled} />
              Ativo
            </label>
          </div>
        </div>

        {/* Source & Destination */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Origem
            </span>
            <Select value={srcRemote} onChange={(e) => setSrcRemote(e.target.value)} required>
              <option value="">Selecione a nuvem</option>
              {remotes.map((r) => (
                <option key={r.name} value={r.name}>
                  {r.name} ({r.provider})
                </option>
              ))}
            </Select>
            <Input
              value={srcPath}
              onChange={(e) => setSrcPath(e.target.value)}
              placeholder="Pasta origem (vazio = raiz)"
            />
          </div>

          <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Destino
            </span>
            <Select value={dstRemote} onChange={(e) => setDstRemote(e.target.value)} required>
              <option value="">Selecione a nuvem</option>
              {remotes.map((r) => (
                <option key={r.name} value={r.name}>
                  {r.name} ({r.provider})
                </option>
              ))}
            </Select>
            <Input
              value={dstPath}
              onChange={(e) => setDstPath(e.target.value)}
              placeholder="Pasta destino (vazio = raiz)"
            />
          </div>
        </div>

        {/* Mode */}
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            Modo de Transferência
          </label>
          <Select value={mode} onChange={(e) => setMode(e.target.value as TransferMode)}>
            <option value="copy">Copiar (seguro — não apaga arquivos no destino)</option>
            <option value="move">Mover (remove da origem após copiar)</option>
            <option value="sync">Sincronizar (pode apagar arquivos extras no destino)</option>
            <option value="mirror">Espelhar (sincronização estrita com checksum)</option>
          </Select>
          {(mode === 'sync' || mode === 'mirror') && (
            <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[var(--signal-danger)]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              Cuidado: arquivos extras no destino serão excluídos automaticamente a cada execução.
            </p>
          )}
        </div>

        {/* Frequency Builder */}
        <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <CalendarClock className="h-4 w-4 text-[var(--text-secondary)]" />
            Frequência
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(['daily', 'weekly', 'custom'] as FrequencyType[]).map((ft) => (
              <button
                key={ft}
                type="button"
                onClick={() => setFreqType(ft)}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  freqType === ft
                    ? 'bg-[var(--accent-ink)] text-[var(--accent-ink-fg)]'
                    : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                )}
              >
                {ft === 'daily' ? 'Diária' : ft === 'weekly' ? 'Semanal' : 'Cron personalizado'}
              </button>
            ))}
          </div>

          {freqType !== 'custom' ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <label className="text-xs text-[var(--text-secondary)]">Horário:</label>
                <Input
                  type="time"
                  value={`${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`}
                  onChange={(e) => {
                    const [h, m] = e.target.value.split(':');
                    if (h) setHour(h);
                    if (m) setMinute(m);
                  }}
                  className="w-32 font-mono"
                />
              </div>
              {freqType === 'weekly' && (
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((d) => {
                    const active = weekdays.includes(d.id);
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => toggleDay(d.id)}
                        className={cn(
                          'h-8 w-11 rounded-md text-xs font-medium transition-colors cursor-pointer',
                          active
                            ? 'bg-[var(--accent-ink)] text-[var(--accent-ink-fg)]'
                            : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                        )}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div>
              <Input
                value={customCron}
                onChange={(e) => setCustomCron(e.target.value)}
                placeholder="minuto hora dia mês dia-da-semana (ex: 0 */6 * * *)"
                className="font-mono text-xs"
              />
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                Formato padrão 5 campos. Exemplos: <code>0 */6 * * *</code> (a cada 6h),{' '}
                <code>30 2 * * 0</code> (domingos às 02:30).
              </p>
            </div>
          )}

          {/* Cron Preview */}
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-xs">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>Expressão gerada:</span>
              <code className="font-mono font-semibold text-[var(--text-primary)]">
                {computedCron}
              </code>
            </div>
            {cronError ? (
              <p className="mt-1.5 text-[var(--signal-danger)]">{cronError}</p>
            ) : (
              nextRuns.length > 0 && (
                <div className="mt-2 space-y-0.5 text-[11px] text-[var(--text-secondary)]">
                  <div className="flex items-center gap-1 font-medium text-[var(--text-muted)]">
                    <Clock className="h-3 w-3" />
                    Próximas execuções:
                  </div>
                  {nextRuns.slice(0, 3).map((iso) => (
                    <div key={iso} className="pl-4 font-mono tabular-nums">
                      • {formatDateTime(iso, language)}
                    </div>
                  ))}
                </div>
              )
            )}
          </div>
        </div>

        {/* Compact Options */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Transferências paralelas
            </label>
            <Input
              type="number"
              min={1}
              max={64}
              value={transfers}
              onChange={(e) => setTransfers(Number(e.target.value))}
              className="font-mono"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Limite de banda (opcional)
            </label>
            <Input
              value={bwlimit}
              onChange={(e) => setBwlimit(e.target.value)}
              placeholder="Ex: 50M (vazio = sem limite)"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-6 pt-1 text-xs text-[var(--text-secondary)]">
          <label className="flex items-center gap-2">
            <Switch checked={ignoreExisting} onChange={setIgnoreExisting} />
            Ignorar existentes
          </label>
          <label className="flex items-center gap-2">
            <Switch checked={checksum} onChange={setChecksum} />
            Verificar checksum
          </label>
        </div>
      </form>
    </Modal>
  );
}
