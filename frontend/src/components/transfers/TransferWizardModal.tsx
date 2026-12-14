import React, { useEffect, useState } from 'react';
import {
  Copy,
  MoveRight,
  RefreshCw,
  ShieldAlert,
  AlertTriangle,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Play,
  Zap,
} from 'lucide-react';
import { api } from '../../lib/api';
import type { DryRunResult, RemoteInfo, TransferItemRef, TransferMode, TransferOptions } from '../../types';
import { useI18n } from '../../i18n';
import { useToast } from '../../contexts/ToastContext';
import { Button, Input, Modal, Select, Switch, Textarea, Badge } from '../ui';
import { cn } from '../../lib/utils';
import { DryRunModal } from './DryRunModal';

interface TransferWizardModalProps {
  open: boolean;
  onClose: () => void;
  remotes: RemoteInfo[];
  initialSrcRemote?: string;
  initialSrcPath?: string;
  initialDstRemote?: string;
  initialDstPath?: string;
  initialMode?: TransferMode;
  selectedItems?: TransferItemRef[];
  onJobCreated?: () => void;
}

export function TransferWizardModal({
  open,
  onClose,
  remotes,
  initialSrcRemote = '',
  initialSrcPath = '',
  initialDstRemote = '',
  initialDstPath = '',
  initialMode = 'copy',
  selectedItems,
  onJobCreated,
}: TransferWizardModalProps) {
  const { t } = useI18n();
  const { toast } = useToast();

  const [srcRemote, setSrcRemote] = useState(initialSrcRemote);
  const [srcPath, setSrcPath] = useState(initialSrcPath);
  const [dstRemote, setDstRemote] = useState(initialDstRemote);
  const [dstPath, setDstPath] = useState(initialDstPath);
  const [mode, setMode] = useState<TransferMode>(initialMode);

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [profile, setProfile] = useState<'auto' | 'safe' | 'balanced' | 'turbo' | 'custom'>('auto');
  const [transfers, setTransfers] = useState(8);
  const [checkers, setCheckers] = useState(8);
  const [bufferSizeMb, setBufferSizeMb] = useState(64);
  const [multiThreadStreams, setMultiThreadStreams] = useState(0);
  const [orderBy, setOrderBy] = useState('size,mixed,50');
  const [fastList, setFastList] = useState(true);
  const [bwlimit, setBwlimit] = useState('');
  const [includeText, setIncludeText] = useState('');
  const [excludeText, setExcludeText] = useState('');
  const [ignoreExisting, setIgnoreExisting] = useState(false);
  const [checksum, setChecksum] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [dryRunResult, setDryRunResult] = useState<DryRunResult | null>(null);

  const hasSelectedItems = Boolean(selectedItems && selectedItems.length > 0);

  useEffect(() => {
    if (!open) return;
    setSrcRemote(initialSrcRemote || remotes[0]?.name || '');
    setSrcPath(initialSrcPath);
    setDstRemote(
      initialDstRemote ||
        remotes.find((r) => r.name !== (initialSrcRemote || remotes[0]?.name))?.name ||
        remotes[0]?.name ||
        ''
    );
    setDstPath(initialDstPath);
    setMode(initialMode);
    setProfile('auto');
    setDryRunResult(null);

    api
      .getSettings()
      .then(({ settings }) => {
        setTransfers(settings.defaultTransfers || 8);
        setCheckers(settings.defaultCheckers || 8);
        setBufferSizeMb(settings.defaultBufferSizeMb || 64);
        setMultiThreadStreams(
          typeof settings.defaultMultiThreadStreams === 'number'
            ? settings.defaultMultiThreadStreams
            : 0
        );
        setOrderBy(settings.defaultOrderBy || 'size,mixed,50');
        setFastList(settings.defaultFastList ?? true);
        setBwlimit(settings.defaultBwlimit || '');
        setChecksum(settings.defaultChecksum);
        setIgnoreExisting(settings.defaultIgnoreExisting);
      })
      .catch(() => undefined);
  }, [open, initialSrcRemote, initialSrcPath, initialDstRemote, initialDstPath, initialMode, remotes]);

  const applyPreset = (preset: 'auto' | 'safe' | 'balanced' | 'turbo') => {
    setProfile(preset);
    if (preset === 'safe') {
      setTransfers(4);
      setCheckers(4);
      setBufferSizeMb(32);
      setMultiThreadStreams(0);
      setFastList(false);
    } else if (preset === 'balanced' || preset === 'auto') {
      setTransfers(8);
      setCheckers(8);
      setBufferSizeMb(64);
      setMultiThreadStreams(0);
      setFastList(true);
    } else {
      setTransfers(12);
      setCheckers(12);
      setBufferSizeMb(64);
      setMultiThreadStreams(0);
      setFastList(true);
    }
  };

  const buildOptions = (): TransferOptions => ({
    profile,
    ...(profile === 'auto'
      ? {}
      : {
          transfers: Number(transfers) || 8,
          checkers: Number(checkers) || 8,
          bufferSizeMb: Number(bufferSizeMb) || 64,
          multiThreadStreams: Math.max(0, Number(multiThreadStreams) || 0),
          fastList,
        }),
    orderBy: orderBy.trim() || 'size,mixed,50',
    retries: 8,
    bwlimit: bwlimit.trim() || undefined,
    include: includeText
      .split(/\r?\n|,/)
      .map((s) => s.trim())
      .filter(Boolean),
    exclude: excludeText
      .split(/\r?\n|,/)
      .map((s) => s.trim())
      .filter(Boolean),
    ignoreExisting,
    checksum,
  });

  const handleSimulate = async () => {
    if (!srcRemote || !dstRemote) {
      toast({ title: 'Selecione a nuvem de origem e a de destino.', variant: 'warning' });
      return;
    }
    setSimulating(true);
    try {
      const res = await api.dryRun({
        mode,
        srcRemote,
        srcPath,
        dstRemote,
        dstPath,
        options: buildOptions(),
      });
      setDryRunResult(res.result);
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro na simulação.', variant: 'error' });
    } finally {
      setSimulating(false);
    }
  };

  const handleStart = async () => {
    if (!srcRemote || !dstRemote) {
      toast({ title: 'Selecione a nuvem de origem e a de destino.', variant: 'warning' });
      return;
    }
    setSubmitting(true);
    try {
      await api.createJob({
        mode,
        srcRemote,
        srcPath,
        dstRemote,
        dstPath,
        items: hasSelectedItems ? selectedItems : undefined,
        options: buildOptions(),
      });
      toast({
        title: 'Transferência adicionada à fila!',
        description: `${srcRemote}:/${srcPath} → ${dstRemote}:/${dstPath}`,
        variant: 'success',
      });
      setDryRunResult(null);
      onClose();
      onJobCreated?.();
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Erro ao iniciar transferência.',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const modeCards: Array<{
    id: TransferMode;
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
    danger?: boolean;
  }> = [
    { id: 'copy', title: t.transfer.modes.copy, desc: t.transfer.modes.copyDesc, icon: Copy },
    { id: 'move', title: t.transfer.modes.move, desc: t.transfer.modes.moveDesc, icon: MoveRight },
    {
      id: 'sync',
      title: t.transfer.modes.sync,
      desc: t.transfer.modes.syncDesc,
      icon: RefreshCw,
      danger: true,
    },
    {
      id: 'mirror',
      title: t.transfer.modes.mirror,
      desc: t.transfer.modes.mirrorDesc,
      icon: ShieldAlert,
      danger: true,
    },
  ];

  const availableModes = hasSelectedItems
    ? modeCards.filter((m) => m.id === 'copy' || m.id === 'move')
    : modeCards;

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="lg"
        title="Assistente de Transferência"
        description={
          hasSelectedItems
            ? `Transferindo ${selectedItems!.length} item(ns) selecionado(s).`
            : 'Configure origem, destino, modo de transferência e perfil de velocidade.'
        }
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            {!hasSelectedItems ? (
              <Button variant="outline" size="sm" onClick={() => void handleSimulate()} loading={simulating}>
                <FlaskConical className="h-3.5 w-3.5" />
                {t.transfer.dryRunBtn}
              </Button>
            ) : (
              <div />
            )}
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={onClose}>
                {t.common.cancel}
              </Button>
              <Button
                size="sm"
                variant={mode === 'sync' || mode === 'mirror' ? 'danger' : 'primary'}
                onClick={() => void handleStart()}
                loading={submitting}
              >
                <Play className="h-3.5 w-3.5" />
                {t.transfer.startNowBtn}
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          {/* Source & Destination */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3.5">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Origem
              </div>
              <Select value={srcRemote} onChange={(e) => setSrcRemote(e.target.value)} disabled={hasSelectedItems}>
                <option value="">{t.common.selectCloud}</option>
                {remotes.map((r) => (
                  <option key={r.name} value={r.name}>
                    {r.name} ({r.provider})
                  </option>
                ))}
              </Select>
              <Input
                value={srcPath}
                onChange={(e) => setSrcPath(e.target.value)}
                disabled={hasSelectedItems}
                placeholder="Pasta de origem (vazio = raiz)"
              />
              {hasSelectedItems && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {selectedItems!.slice(0, 4).map((i) => (
                    <Badge key={i.path} variant="green">
                      {i.name}
                    </Badge>
                  ))}
                  {selectedItems!.length > 4 && (
                    <Badge variant="neutral">+{selectedItems!.length - 4}</Badge>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3.5">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Destino
              </div>
              <Select value={dstRemote} onChange={(e) => setDstRemote(e.target.value)}>
                <option value="">{t.common.selectCloud}</option>
                {remotes.map((r) => (
                  <option key={r.name} value={r.name}>
                    {r.name} ({r.provider})
                  </option>
                ))}
              </Select>
              <Input
                value={dstPath}
                onChange={(e) => setDstPath(e.target.value)}
                placeholder="Pasta de destino (vazio = raiz)"
              />
            </div>
          </div>

          {/* Transfer Mode */}
          <div>
            <label className="mb-2 block font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Modo de Transferência
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {availableModes.map((m) => {
                const Icon = m.icon;
                const active = mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id)}
                    className={cn(
                      'flex items-start gap-2.5 rounded-md border p-3 text-left transition-colors cursor-pointer',
                      active
                        ? m.danger
                          ? 'border-red-500/60 bg-[var(--signal-danger-bg)]'
                          : 'border-emerald-500/60 bg-[var(--signal-ok-bg)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                    )}
                  >
                    <Icon
                      className={cn(
                        'mt-0.5 h-4 w-4 shrink-0',
                        m.danger ? 'text-[var(--signal-danger)]' : 'text-[var(--signal-ok)]'
                      )}
                    />
                    <div>
                      <div className="text-xs font-semibold text-[var(--text-primary)]">{m.title}</div>
                      <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">{m.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {(mode === 'sync' || mode === 'mirror') && (
            <div className="flex items-start gap-2.5 rounded-md border border-red-500/30 bg-[var(--signal-danger-bg)] p-3 text-xs text-[var(--signal-danger)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t.transfer.syncDangerWarning}</span>
            </div>
          )}

          {/* Quick Performance Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
            <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
              <Zap className="h-3.5 w-3.5 text-[var(--signal-ok)]" />
              Perfil:
              <span className="font-mono text-[11px] text-[var(--text-primary)]">
                {profile === 'auto'
                  ? 'Auto por provedor'
                  : `${transfers}x · ${checkers} chk · MT ${multiThreadStreams}`}
              </span>
            </span>
            <div className="flex flex-wrap items-center gap-1">
              <Button type="button" size="xs" variant={profile === 'auto' ? 'primary' : 'outline'} onClick={() => applyPreset('auto')}>
                Auto
              </Button>
              <Button type="button" size="xs" variant={profile === 'safe' ? 'primary' : 'outline'} onClick={() => applyPreset('safe')}>
                Seguro 4x
              </Button>
              <Button type="button" size="xs" variant={profile === 'balanced' ? 'primary' : 'outline'} onClick={() => applyPreset('balanced')}>
                Padrão 8x
              </Button>
              <Button type="button" size="xs" variant={profile === 'turbo' ? 'primary' : 'outline'} onClick={() => applyPreset('turbo')}>
                Turbo 12x
              </Button>
            </div>
          </div>

          {/* Advanced Options */}
          <div className="rounded-md border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setShowAdvanced((s) => !s)}
              className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                {t.transfer.advancedOptions}
              </span>
              {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>

            {showAdvanced && (
              <div className="space-y-4 border-t border-[var(--border-subtle)] p-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                      Transferências
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={64}
                      value={transfers}
                      onChange={(e) => {
                        setProfile('custom');
                        setTransfers(Number(e.target.value));
                      }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                      Checkers
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={64}
                      value={checkers}
                      onChange={(e) => {
                        setProfile('custom');
                        setCheckers(Number(e.target.value));
                      }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                      Buffer (MB)
                    </label>
                    <Input
                      type="number"
                      min={4}
                      max={512}
                      value={bufferSizeMb}
                      onChange={(e) => {
                        setProfile('custom');
                        setBufferSizeMb(Number(e.target.value));
                      }}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                      Multi-thread (0 = nuvem)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      max={32}
                      value={multiThreadStreams}
                      onChange={(e) => {
                        setProfile('custom');
                        setMultiThreadStreams(Number(e.target.value));
                      }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                      Ordenação (--order-by)
                    </label>
                    <Input
                      value={orderBy}
                      onChange={(e) => setOrderBy(e.target.value)}
                      placeholder="size,mixed,50"
                      className="font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                      {t.transfer.bwLimit}
                    </label>
                    <Input
                      value={bwlimit}
                      onChange={(e) => setBwlimit(e.target.value)}
                      placeholder="Ex: 50M, 500K (vazio = ilimitado)"
                    />
                  </div>
                </div>

                {!hasSelectedItems && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                        {t.transfer.includeFilters}
                      </label>
                      <Textarea value={includeText} onChange={(e) => setIncludeText(e.target.value)} placeholder={'*.jpg\n*.pdf'} className="min-h-[66px] font-mono text-xs" />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                        {t.transfer.excludeFilters}
                      </label>
                      <Textarea value={excludeText} onChange={(e) => setExcludeText(e.target.value)} placeholder={'*.tmp\nnode_modules/**'} className="min-h-[66px] font-mono text-xs" />
                    </div>
                  </div>
                )}

                <div className="space-y-2 pt-1">
                  <label className="flex items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
                    <span>Usar --fast-list (listagem rápida em memória)</span>
                    <Switch checked={fastList} onChange={setFastList} />
                  </label>
                  <label className="flex items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
                    <span>{t.transfer.ignoreExisting}</span>
                    <Switch checked={ignoreExisting} onChange={setIgnoreExisting} />
                  </label>
                  <label className="flex items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
                    <span>{t.transfer.checksum}</span>
                    <Switch checked={checksum} onChange={setChecksum} />
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>
      </Modal>

      <DryRunModal
        open={Boolean(dryRunResult)}
        onClose={() => setDryRunResult(null)}
        result={dryRunResult}
        onConfirmExecute={() => void handleStart()}
        executing={submitting}
      />
    </>
  );
}
