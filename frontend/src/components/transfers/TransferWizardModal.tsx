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
  const [transfers, setTransfers] = useState(4);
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
    setDryRunResult(null);

    api
      .getSettings()
      .then(({ settings }) => {
        setTransfers(settings.defaultTransfers || 4);
        setBwlimit(settings.defaultBwlimit || '');
        setChecksum(settings.defaultChecksum);
        setIgnoreExisting(settings.defaultIgnoreExisting);
      })
      .catch(() => undefined);
  }, [open, initialSrcRemote, initialSrcPath, initialDstRemote, initialDstPath, initialMode, remotes]);

  const buildOptions = (): TransferOptions => ({
    transfers: Number(transfers) || 4,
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
            : 'Configure origem, destino, modo de transferência e opções avançadas.'
        }
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            {!hasSelectedItems ? (
              <Button variant="outline" onClick={() => void handleSimulate()} loading={simulating}>
                <FlaskConical className="h-4 w-4" />
                {t.transfer.dryRunBtn}
              </Button>
            ) : (
              <div />
            )}
            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={onClose}>
                {t.common.cancel}
              </Button>
              <Button
                variant={mode === 'sync' || mode === 'mirror' ? 'danger' : 'primary'}
                onClick={() => void handleStart()}
                loading={submitting}
              >
                <Play className="h-4 w-4" />
                {t.transfer.startNowBtn}
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-5">
          {/* Source & Destination */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Origem</div>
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
                    <Badge key={i.path} variant="blue">
                      {i.name}
                    </Badge>
                  ))}
                  {selectedItems!.length > 4 && (
                    <Badge variant="neutral">+{selectedItems!.length - 4}</Badge>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Destino</div>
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
            <label className="mb-2 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Modo de Transferência
            </label>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {availableModes.map((m) => {
                const Icon = m.icon;
                const active = mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id)}
                    className={cn(
                      'flex items-start gap-3 rounded-xl border p-3 text-left transition-all cursor-pointer',
                      active
                        ? m.danger
                          ? 'border-red-500 bg-red-50/70 dark:bg-red-950/30'
                          : 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                        : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
                    )}
                  >
                    <Icon
                      className={cn(
                        'mt-0.5 h-4 w-4 shrink-0',
                        m.danger ? 'text-red-500' : 'text-blue-600 dark:text-blue-400'
                      )}
                    />
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {m.title}
                      </div>
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                        {m.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Clear warning for Sync / Mirror */}
          {(mode === 'sync' || mode === 'mirror') && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <span>{t.transfer.syncDangerWarning}</span>
            </div>
          )}

          {/* Friendly Advanced Options */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowAdvanced((s) => !s)}
              className="flex w-full items-center justify-between px-4 py-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/50 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-slate-400" />
                {t.transfer.advancedOptions}
              </span>
              {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>

            {showAdvanced && (
              <div className="space-y-4 border-t border-slate-200 p-4 dark:border-slate-800">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      {t.transfer.parallelTransfers}
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={32}
                      value={transfers}
                      onChange={(e) => setTransfers(Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      {t.transfer.bwLimit}
                    </label>
                    <Input
                      value={bwlimit}
                      onChange={(e) => setBwlimit(e.target.value)}
                      placeholder="Ex: 10M, 500K"
                    />
                  </div>
                </div>

                {!hasSelectedItems && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                        {t.transfer.includeFilters}
                      </label>
                      <Textarea
                        value={includeText}
                        onChange={(e) => setIncludeText(e.target.value)}
                        placeholder={'*.jpg\n*.pdf'}
                        className="min-h-[70px] font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                        {t.transfer.excludeFilters}
                      </label>
                      <Textarea
                        value={excludeText}
                        onChange={(e) => setExcludeText(e.target.value)}
                        placeholder={'*.tmp\nnode_modules/**'}
                        className="min-h-[70px] font-mono text-xs"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-2.5 pt-1">
                  <label className="flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-300">
                    <span>{t.transfer.ignoreExisting}</span>
                    <Switch checked={ignoreExisting} onChange={setIgnoreExisting} />
                  </label>
                  <label className="flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-300">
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
