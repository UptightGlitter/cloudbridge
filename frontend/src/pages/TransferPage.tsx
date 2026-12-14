import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Wand2,
  ArrowRight,
  ArrowLeft,
  Copy,
  MoveRight,
} from 'lucide-react';
import { api } from '../lib/api';
import type { FileItem, RemoteInfo, TransferItemRef } from '../types';
import { useI18n } from '../i18n';
import { useToast } from '../contexts/ToastContext';
import { Button, Modal } from '../components/ui';
import { FilePane, type CrossPaneDragPayload } from '../components/files/FilePane';
import { TransferWizardModal } from '../components/transfers/TransferWizardModal';

interface TransferPageProps {
  initialLeftRemote?: string;
  initialLeftPath?: string;
  onGoToQueue: () => void;
}

export function TransferPage({
  initialLeftRemote = '',
  initialLeftPath = '',
  onGoToQueue,
}: TransferPageProps) {
  const { t } = useI18n();
  const { toast } = useToast();

  const [remotes, setRemotes] = useState<RemoteInfo[]>([]);
  const [leftRemote, setLeftRemote] = useState(initialLeftRemote);
  const [leftPath, setLeftPath] = useState(initialLeftPath);
  const [leftSelected, setLeftSelected] = useState<FileItem[]>([]);

  const [rightRemote, setRightRemote] = useState('');
  const [rightPath, setRightPath] = useState('');
  const [rightSelected, setRightSelected] = useState<FileItem[]>([]);

  const [refreshTick, setRefreshTick] = useState(0);
  const [wizardOpen, setWizardOpen] = useState(false);

  // Drop confirmation modal (lets user pick Copy or Move when dragging between panes)
  const [pendingDrop, setPendingDrop] = useState<{
    srcRemote: string;
    srcPath: string;
    dstRemote: string;
    dstPath: string;
    items: TransferItemRef[];
  } | null>(null);
  const [dropping, setDropping] = useState(false);

  useEffect(() => {
    api
      .listRemotes(false)
      .then((res) => {
        setRemotes(res.remotes);
        if (!leftRemote && res.remotes.length > 0) {
          setLeftRemote(initialLeftRemote || res.remotes[0].name);
        }
        if (!rightRemote && res.remotes.length > 0) {
          const second = res.remotes.find((r) => r.name !== (initialLeftRemote || res.remotes[0].name));
          setRightRemote(second ? second.name : res.remotes[0].name);
        }
      })
      .catch(() => undefined);
  }, [initialLeftRemote, leftRemote, rightRemote]);

  const enqueueQuickTransfer = async (
    mode: 'copy' | 'move',
    srcRemote: string,
    srcPath: string,
    dstRemote: string,
    dstPath: string,
    items: TransferItemRef[]
  ) => {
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
      });
      toast({
        title: `${mode === 'copy' ? 'Cópia' : 'Movimentação'} iniciada!`,
        description: `${items.length} item(ns): ${srcRemote}: → ${dstRemote}:`,
        variant: 'success',
      });
      setPendingDrop(null);
      setLeftSelected([]);
      setRightSelected([]);
      setTimeout(() => setRefreshTick((n) => n + 1), 1500);
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao iniciar transferência.', variant: 'error' });
    } finally {
      setDropping(false);
    }
  };

  const handleDropBetweenPanes = (
    payload: CrossPaneDragPayload,
    dstRemote: string,
    dstPath: string
  ) => {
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

  return (
    <div className="mx-auto flex h-[calc(100vh-5.5rem)] max-w-[1600px] flex-col gap-3">
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {t.transfer.title}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">{t.transfer.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleSwapPanes}>
            <ArrowLeftRight className="h-4 w-4" />
            {t.transfer.swapPanes}
          </Button>
          <Button size="sm" onClick={() => setWizardOpen(true)}>
            <Wand2 className="h-4 w-4" />
            {t.transfer.wizardBtn}
          </Button>
        </div>
      </div>

      {/* Quick Direction Transfer Bar */}
      <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <Button
          size="xs"
          disabled={!leftRemote || !rightRemote || leftSelected.length === 0}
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
          disabled={!leftRemote || !rightRemote || leftSelected.length === 0}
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

        <div className="mx-1 hidden h-4 w-px bg-slate-200 dark:bg-slate-700 sm:block" />

        <Button
          size="xs"
          disabled={!leftRemote || !rightRemote || rightSelected.length === 0}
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
          disabled={!leftRemote || !rightRemote || rightSelected.length === 0}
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

      {/* Side-by-side Dual Panes */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-2">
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

      {/* Drag & Drop Action Modal */}
      <Modal
        open={Boolean(pendingDrop)}
        onClose={() => setPendingDrop(null)}
        size="sm"
        title="Confirmar Transferência por Arrastar e Soltar"
        description={
          pendingDrop
            ? `${pendingDrop.items.length} item(ns) de ${pendingDrop.srcRemote}:/${pendingDrop.srcPath} para ${pendingDrop.dstRemote}:/${pendingDrop.dstPath}`
            : undefined
        }
        footer={
          <Button variant="ghost" onClick={() => setPendingDrop(null)} disabled={dropping}>
            Cancelar
          </Button>
        }
      >
        {pendingDrop && (
          <div className="space-y-3">
            <div className="flex items-center justify-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs font-mono dark:bg-slate-800/60">
              <span>{pendingDrop.srcRemote}:</span>
              <ArrowRight className="h-4 w-4 text-blue-500" />
              <span>{pendingDrop.dstRemote}:</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <Button
                loading={dropping}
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
                <Copy className="h-4 w-4" />
                Copiar
              </Button>
              <Button
                variant="outline"
                loading={dropping}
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
                <MoveRight className="h-4 w-4" />
                Mover
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Full Task Wizard */}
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
