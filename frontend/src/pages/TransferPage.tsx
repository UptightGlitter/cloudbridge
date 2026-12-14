import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Wand2,
  ArrowRight,
  ArrowLeft,
  Copy,
  MoveRight,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import { OFFLINE_ACTION_TOOLTIP } from '../lib/networkMonitor';
import { getCachedRemotes } from '../lib/offlineCache';
import type { FileItem, RemoteInfo, TransferItemRef, TransferOptions } from '../types';
import { useI18n } from '../i18n';
import { useToast } from '../contexts/ToastContext';
import { useNetwork } from '../contexts/NetworkContext';
import { Button, Modal } from '../components/ui';
import { FilePane, type CrossPaneDragPayload } from '../components/files/FilePane';
import { TransferWizardModal } from '../components/transfers/TransferWizardModal';
import { cn } from '../lib/utils';

interface TransferPageProps {
  initialLeftRemote?: string;
  initialLeftPath?: string;
  onGoToQueue: () => void;
}

type SpeedMode = 'auto' | 'safe' | 'balanced' | 'turbo';

const SPEED_PROFILE_OPTS: Record<SpeedMode, TransferOptions> = {
  auto: {
    profile: 'auto',
    orderBy: 'size,mixed,50',
    retries: 8,
  },
  safe: {
    profile: 'safe',
    transfers: 4,
    checkers: 4,
    bufferSizeMb: 32,
    multiThreadStreams: 0,
    orderBy: 'size,mixed,50',
    retries: 8,
    fastList: false,
  },
  balanced: {
    profile: 'balanced',
    transfers: 8,
    checkers: 8,
    bufferSizeMb: 64,
    multiThreadStreams: 0,
    orderBy: 'size,mixed,50',
    retries: 8,
    fastList: true,
  },
  turbo: {
    profile: 'turbo',
    transfers: 12,
    checkers: 12,
    bufferSizeMb: 64,
    multiThreadStreams: 0,
    orderBy: 'size,mixed,50',
    retries: 8,
    fastList: true,
  },
};

export function TransferPage({
  initialLeftRemote = '',
  initialLeftPath = '',
  onGoToQueue,
}: TransferPageProps) {
  const { t } = useI18n();
  const { toast } = useToast();
  const { isOffline, reconnectTick } = useNetwork();

  const [remotes, setRemotes] = useState<RemoteInfo[]>([]);
  const [leftRemote, setLeftRemote] = useState(initialLeftRemote);
  const [leftPath, setLeftPath] = useState(initialLeftPath);
  const [leftSelected, setLeftSelected] = useState<FileItem[]>([]);

  const [rightRemote, setRightRemote] = useState('');
  const [rightPath, setRightPath] = useState('');
  const [rightSelected, setRightSelected] = useState<FileItem[]>([]);

  const [speedMode, setSpeedMode] = useState<SpeedMode>('auto');
  const [mobilePane, setMobilePane] = useState<'left' | 'right'>('left');
  const [refreshTick, setRefreshTick] = useState(0);
  const [wizardOpen, setWizardOpen] = useState(false);

  const [pendingDrop, setPendingDrop] = useState<{
    srcRemote: string;
    srcPath: string;
    dstRemote: string;
    dstPath: string;
    items: TransferItemRef[];
  } | null>(null);
  const [dropping, setDropping] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const applyRemotes = (list: RemoteInfo[]) => {
      if (cancelled || list.length === 0) return;
      setRemotes(list);
      const preferredLeft = initialLeftRemote || list[0].name;
      setLeftRemote((curr) => curr || preferredLeft);
      setRightRemote((curr) => {
        if (curr) return curr;
        const second = list.find((r) => r.name !== preferredLeft);
        return second ? second.name : list[0].name;
      });
    };

    void getCachedRemotes().then((cached) => {
      if (cached && cached.remotes.length > 0) {
        applyRemotes(cached.remotes);
      }
    });

    if (!isOffline) {
      api
        .listRemotes(false)
        .then((res) => applyRemotes(res.remotes))
        .catch(() => undefined);
    }

    return () => {
      cancelled = true;
    };
  }, [initialLeftRemote, isOffline, reconnectTick]);

  const enqueueQuickTransfer = async (
    mode: 'copy' | 'move',
    srcRemote: string,
    srcPath: string,
    dstRemote: string,
    dstPath: string,
    items: TransferItemRef[]
  ) => {
    if (isOffline) {
      toast({ title: OFFLINE_ACTION_TOOLTIP, variant: 'warning' });
      return;
    }
    if (!srcRemote || !dstRemote) {
      toast({ title: 'Selecione as duas nuvens antes de transferir.', variant: 'warning' });
      return;
    }
    if (items.length === 0) {
      toast({ title: 'Selecione pelo menos um arquivo ou pasta.', variant: 'warning' });
      return;
    }
    setDropping(true);
    try {
      await api.createJob({
        mode,
        srcRemote,
        srcPath,
        dstRemote,
        dstPath,
        items,
        options: SPEED_PROFILE_OPTS[speedMode],
      });
      toast({
        title: `${mode === 'copy' ? 'Cópia' : 'Movimentação'} iniciada (${speedMode.toUpperCase()})`,
        description: `${items.length} item(ns): ${srcRemote}: → ${dstRemote}:`,
        variant: 'success',
      });
      setPendingDrop(null);
      setLeftSelected([]);
      setRightSelected([]);
      setTimeout(() => setRefreshTick((n) => n + 1), 1500);
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Erro ao iniciar transferência.',
        variant: 'error',
      });
    } finally {
      setDropping(false);
    }
  };

  const handleDropBetweenPanes = (
    payload: CrossPaneDragPayload,
    dstRemote: string,
    dstPath: string
  ) => {
    if (isOffline) {
      toast({ title: OFFLINE_ACTION_TOOLTIP, variant: 'warning' });
      return;
    }
    setPendingDrop({
      srcRemote: payload.srcRemote,
      srcPath: payload.srcPath,
      dstRemote,
      dstPath,
      items: payload.items,
    });
  };

  const handleSwapPanes = () => {
    setLeftRemote(rightRemote);
    setLeftPath(rightPath);
    setRightRemote(leftRemote);
    setRightPath(leftPath);
    setLeftSelected([]);
    setRightSelected([]);
  };

  const activeMobileSelected = mobilePane === 'left' ? leftSelected : rightSelected;
  const activeMobileSrcRemote = mobilePane === 'left' ? leftRemote : rightRemote;
  const activeMobileSrcPath = mobilePane === 'left' ? leftPath : rightPath;
  const activeMobileDstRemote = mobilePane === 'left' ? rightRemote : leftRemote;
  const activeMobileDstPath = mobilePane === 'left' ? rightPath : leftPath;
  const mobileDstLabel = activeMobileDstRemote
    ? `${activeMobileDstRemote}:/${activeMobileDstPath}`
    : 'Selecione o destino (B)';

  return (
    <div className="mx-auto flex h-[calc(100dvh-5.25rem)] max-w-[1680px] flex-col gap-2.5 sm:gap-3">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h1
            title={t.transfer.title}
            className="truncate text-[15px] font-semibold tracking-tight text-[var(--text-primary)] sm:text-xl"
          >
            {t.transfer.title}
          </h1>
          <p className="hidden text-xs text-[var(--text-secondary)] sm:block">
            {t.transfer.subtitle}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleSwapPanes}
            title={t.transfer.swapPanes}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t.transfer.swapPanes}</span>
          </Button>
          <Button
            size="sm"
            disabled={isOffline}
            title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.transfer.wizardBtn}
            onClick={() => setWizardOpen(true)}
          >
            <Wand2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t.transfer.wizardBtn}</span>
            <span className="sm:hidden">Assistente</span>
          </Button>
        </div>
      </div>

      {/* Mobile Pane Switcher (< lg): gives full height to active pane instead of crushing two panes */}
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 lg:hidden">
        <button
          type="button"
          onClick={() => setMobilePane('left')}
          className={cn(
            'flex items-center justify-between gap-1.5 rounded-md px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
            mobilePane === 'left'
              ? 'bg-[var(--accent-ink)] text-[var(--accent-ink-fg)] font-semibold'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
          )}
        >
          <span className="min-w-0 truncate">
            <span className="block font-mono text-[9px] uppercase opacity-70">Origem (A)</span>
            <span className="truncate">{leftRemote || 'Selecionar'}</span>
          </span>
          {leftSelected.length > 0 && (
            <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-400">
              {leftSelected.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setMobilePane('right')}
          className={cn(
            'flex items-center justify-between gap-1.5 rounded-md px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
            mobilePane === 'right'
              ? 'bg-[var(--accent-ink)] text-[var(--accent-ink-fg)] font-semibold'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
          )}
        >
          <span className="min-w-0 truncate">
            <span className="block font-mono text-[9px] uppercase opacity-70">Destino (B)</span>
            <span className="truncate">{rightRemote || 'Selecionar'}</span>
          </span>
          {rightSelected.length > 0 && (
            <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-400">
              {rightSelected.length}
            </span>
          )}
        </button>
      </div>

      {/* Transfer Bridge & Speed Profile Bar */}
      <div className="cb-surface flex flex-col gap-1.5 rounded-lg px-2.5 py-2 sm:px-3 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-2">
        {/* Mobile destination readout strip (keeps action buttons short and single-line) */}
        <div className="flex items-center justify-between gap-2 text-[11px] lg:hidden">
          <span
            title={mobileDstLabel}
            className="min-w-0 flex-1 truncate font-mono text-[var(--text-muted)]"
          >
            Destino:{' '}
            <strong className="font-semibold text-[var(--text-primary)]">
              {activeMobileDstRemote
                ? `${activeMobileDstRemote}:${activeMobileDstPath ? `/${activeMobileDstPath}` : '/'}`
                : '—'}
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Desktop 4-direction buttons */}
          <div className="hidden flex-wrap items-center gap-1.5 lg:flex">
            <Button
              size="xs"
              disabled={isOffline || !leftRemote || !rightRemote || leftSelected.length === 0}
              title={isOffline ? OFFLINE_ACTION_TOOLTIP : undefined}
              onClick={() =>
                void enqueueQuickTransfer(
                  'copy',
                  leftRemote,
                  leftPath,
                  rightRemote,
                  rightPath,
                  leftSelected.map((i) => ({ path: i.path, name: i.name, isDir: i.isDir }))
                )
              }
            >
              <Copy className="h-3.5 w-3.5" />
              {t.transfer.copyRight}
              {leftSelected.length > 0 && ` (${leftSelected.length})`}
            </Button>

            <Button
              size="xs"
              variant="outline"
              disabled={isOffline || !leftRemote || !rightRemote || leftSelected.length === 0}
              title={isOffline ? OFFLINE_ACTION_TOOLTIP : undefined}
              onClick={() =>
                void enqueueQuickTransfer(
                  'move',
                  leftRemote,
                  leftPath,
                  rightRemote,
                  rightPath,
                  leftSelected.map((i) => ({ path: i.path, name: i.name, isDir: i.isDir }))
                )
              }
            >
              <MoveRight className="h-3.5 w-3.5" />
              {t.transfer.moveRight}
            </Button>

            <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />

            <Button
              size="xs"
              disabled={isOffline || !leftRemote || !rightRemote || rightSelected.length === 0}
              title={isOffline ? OFFLINE_ACTION_TOOLTIP : undefined}
              onClick={() =>
                void enqueueQuickTransfer(
                  'copy',
                  rightRemote,
                  rightPath,
                  leftRemote,
                  leftPath,
                  rightSelected.map((i) => ({ path: i.path, name: i.name, isDir: i.isDir }))
                )
              }
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {t.transfer.copyLeft}
              {rightSelected.length > 0 && ` (${rightSelected.length})`}
            </Button>

            <Button
              size="xs"
              variant="outline"
              disabled={isOffline || !leftRemote || !rightRemote || rightSelected.length === 0}
              title={isOffline ? OFFLINE_ACTION_TOOLTIP : undefined}
              onClick={() =>
                void enqueueQuickTransfer(
                  'move',
                  rightRemote,
                  rightPath,
                  leftRemote,
                  leftPath,
                  rightSelected.map((i) => ({ path: i.path, name: i.name, isDir: i.isDir }))
                )
              }
            >
              {t.transfer.moveLeft}
            </Button>
          </div>

          {/* Mobile compact single-line action buttons */}
          <div className="flex items-center gap-1.5 lg:hidden">
            <Button
              size="xs"
              className="whitespace-nowrap"
              disabled={
                isOffline ||
                !activeMobileSrcRemote ||
                !activeMobileDstRemote ||
                activeMobileSelected.length === 0
              }
              title={
                isOffline
                  ? OFFLINE_ACTION_TOOLTIP
                  : `Copiar para ${mobileDstLabel}`
              }
              onClick={() =>
                void enqueueQuickTransfer(
                  'copy',
                  activeMobileSrcRemote,
                  activeMobileSrcPath,
                  activeMobileDstRemote,
                  activeMobileDstPath,
                  activeMobileSelected.map((i) => ({ path: i.path, name: i.name, isDir: i.isDir }))
                )
              }
            >
              <Copy className="h-3.5 w-3.5" />
              Copiar{activeMobileSelected.length > 0 ? ` (${activeMobileSelected.length})` : ''} →
            </Button>

            <Button
              size="xs"
              variant="outline"
              className="whitespace-nowrap"
              disabled={
                isOffline ||
                !activeMobileSrcRemote ||
                !activeMobileDstRemote ||
                activeMobileSelected.length === 0
              }
              title={
                isOffline
                  ? OFFLINE_ACTION_TOOLTIP
                  : `Mover para ${mobileDstLabel}`
              }
              onClick={() =>
                void enqueueQuickTransfer(
                  'move',
                  activeMobileSrcRemote,
                  activeMobileSrcPath,
                  activeMobileDstRemote,
                  activeMobileDstPath,
                  activeMobileSelected.map((i) => ({ path: i.path, name: i.name, isDir: i.isDir }))
                )
              }
            >
              <MoveRight className="h-3.5 w-3.5" />
              Mover →
            </Button>
          </div>

          {/* Speed Profile Segmented Switch */}
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1 font-mono text-[10px] uppercase text-[var(--text-muted)] md:inline-flex">
              <Zap className="h-3 w-3 text-[var(--signal-ok)]" />
              Perfil:
            </span>
            <div className="flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 text-[11px]">
              {(
                [
                  {
                    id: 'auto',
                    label: 'Auto',
                    short: 'Auto',
                    tip: 'Ajusta automaticamente transfers/checkers por provedor (Drime 8x, OneDrive 6x, pCloud 8x, MEGA 4x)',
                  },
                  { id: 'safe', label: 'Seguro 4x', short: '4x', tip: '4 transfers / 4 checkers (ideal para MEGA)' },
                  { id: 'balanced', label: 'Padrão 8x', short: '8x', tip: '8 transfers / 8 checkers / multi-thread 0' },
                  { id: 'turbo', label: 'Turbo 12x', short: '12x', tip: '12 transfers / 12 checkers' },
                ] as Array<{ id: SpeedMode; label: string; short: string; tip: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.tip}
                  onClick={() => setSpeedMode(opt.id)}
                  className={cn(
                    'rounded px-2 py-1 font-mono transition-colors cursor-pointer',
                    speedMode === opt.id
                      ? 'bg-[var(--accent-ink)] text-[var(--accent-ink-fg)] font-semibold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <span className="hidden sm:inline">{opt.label}</span>
                  <span className="sm:hidden">{opt.short}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Side-by-side Dual Panes (desktop) / Tabbed full-height pane (mobile) */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-2">
        <div className={cn('h-full min-h-0', mobilePane !== 'left' && 'hidden lg:block')}>
          <FilePane
            paneId="dual-left"
            compact
            remotes={remotes}
            remote={leftRemote}
            path={leftPath}
            onRemoteChange={setLeftRemote}
            onPathChange={setLeftPath}
            selectedItems={leftSelected}
            onSelectionChange={setLeftSelected}
            refreshSignal={refreshTick}
            onDropFromOtherPane={handleDropBetweenPanes}
          />
        </div>

        <div className={cn('h-full min-h-0', mobilePane !== 'right' && 'hidden lg:block')}>
          <FilePane
            paneId="dual-right"
            compact
            remotes={remotes}
            remote={rightRemote}
            path={rightPath}
            onRemoteChange={setRightRemote}
            onPathChange={setRightPath}
            selectedItems={rightSelected}
            onSelectionChange={setRightSelected}
            refreshSignal={refreshTick}
            onDropFromOtherPane={handleDropBetweenPanes}
          />
        </div>
      </div>

      {/* Drag & Drop Action Modal */}
      <Modal
        open={Boolean(pendingDrop)}
        onClose={() => setPendingDrop(null)}
        size="sm"
        title="Confirmar Transferência"
        description={
          pendingDrop
            ? `${pendingDrop.items.length} item(ns) de ${pendingDrop.srcRemote}:/${pendingDrop.srcPath} para ${pendingDrop.dstRemote}:/${pendingDrop.dstPath}`
            : undefined
        }
        footer={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setPendingDrop(null)}
            disabled={dropping}
          >
            Cancelar
          </Button>
        }
      >
        {pendingDrop && (
          <div className="space-y-3">
            <div className="flex items-center justify-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs">
              <span>{pendingDrop.srcRemote}:</span>
              <ArrowRight className="h-4 w-4 text-[var(--signal-ok)]" />
              <span>{pendingDrop.dstRemote}:</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button
                size="sm"
                loading={dropping}
                disabled={isOffline}
                title={isOffline ? OFFLINE_ACTION_TOOLTIP : undefined}
                onClick={() =>
                  void enqueueQuickTransfer(
                    'copy',
                    pendingDrop.srcRemote,
                    pendingDrop.srcPath,
                    pendingDrop.dstRemote,
                    pendingDrop.dstPath,
                    pendingDrop.items
                  )
                }
              >
                <Copy className="h-3.5 w-3.5" />
                Copiar
              </Button>
              <Button
                size="sm"
                variant="outline"
                loading={dropping}
                disabled={isOffline}
                title={isOffline ? OFFLINE_ACTION_TOOLTIP : undefined}
                onClick={() =>
                  void enqueueQuickTransfer(
                    'move',
                    pendingDrop.srcRemote,
                    pendingDrop.srcPath,
                    pendingDrop.dstRemote,
                    pendingDrop.dstPath,
                    pendingDrop.items
                  )
                }
              >
                <MoveRight className="h-3.5 w-3.5" />
                Mover
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <TransferWizardModal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        remotes={remotes}
        initialSrcRemote={leftRemote}
        initialSrcPath={leftPath}
        initialDstRemote={rightRemote}
        initialDstPath={rightPath}
        onJobCreated={() => onGoToQueue()}
      />
    </div>
  );
}
