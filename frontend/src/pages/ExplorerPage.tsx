import React, { useEffect, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { api } from '../lib/api';
import { getCachedRemotes } from '../lib/offlineCache';
import type { FileItem, RemoteInfo } from '../types';
import { useI18n } from '../i18n';
import { useNetwork } from '../contexts/NetworkContext';
import { Button } from '../components/ui';
import { FilePane } from '../components/files/FilePane';
import { TransferWizardModal } from '../components/transfers/TransferWizardModal';

interface ExplorerPageProps {
  initialRemote?: string;
  onGoToTransfer: (srcRemote: string, srcPath: string) => void;
  onGoToQueue: () => void;
}

export function ExplorerPage({ initialRemote, onGoToTransfer, onGoToQueue }: ExplorerPageProps) {
  const { t } = useI18n();
  const { isOffline, reconnectTick } = useNetwork();
  const [remotes, setRemotes] = useState<RemoteInfo[]>([]);
  const [remote, setRemote] = useState(initialRemote || '');
  const [path, setPath] = useState('');
  const [selected, setSelected] = useState<FileItem[]>([]);
  const [wizardState, setWizardState] = useState<{
    open: boolean;
    mode: 'copy' | 'move';
    items: FileItem[];
  }>({ open: false, mode: 'copy', items: [] });

  useEffect(() => {
    let cancelled = false;

    const applyRemotes = (list: RemoteInfo[]) => {
      if (cancelled) return;
      setRemotes(list);
      setRemote((curr) => curr || initialRemote || list[0]?.name || '');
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
  }, [initialRemote, isOffline, reconnectTick]);

  useEffect(() => {
    if (initialRemote) {
      setRemote(initialRemote);
      setPath('');
    }
  }, [initialRemote]);

  return (
    <div className="mx-auto flex h-[calc(100dvh-5.25rem)] max-w-7xl flex-col gap-2.5 sm:gap-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="truncate text-lg font-semibold tracking-tight text-[var(--text-primary)] sm:text-xl">
          {t.explorer.title}
        </h1>
        <Button
          size="sm"
          variant="outline"
          disabled={!remote}
          onClick={() => onGoToTransfer(remote, path)}
          className="shrink-0"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Abrir em Dois Painéis</span>
          <span className="sm:hidden">Transferir</span>
        </Button>
      </div>

      <div className="min-h-0 flex-1">
        <FilePane
          paneId="explorer-main"
          remotes={remotes}
          remote={remote}
          path={path}
          onRemoteChange={setRemote}
          onPathChange={setPath}
          selectedItems={selected}
          onSelectionChange={setSelected}
          onRequestTransfer={(mode, items) => setWizardState({ open: true, mode, items })}
        />
      </div>

      <TransferWizardModal
        open={wizardState.open}
        onClose={() => setWizardState((s) => ({ ...s, open: false }))}
        remotes={remotes}
        initialSrcRemote={remote}
        initialSrcPath={path}
        initialMode={wizardState.mode}
        selectedItems={wizardState.items.map((i) => ({
          path: i.path,
          name: i.name,
          isDir: i.isDir,
        }))}
        onJobCreated={() => onGoToQueue()}
      />
    </div>
  );
}
