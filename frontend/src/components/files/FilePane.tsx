import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Folder,
  File,
  Image as ImageIcon,
  Film,
  Music,
  FileText,
  FileCode,
  ChevronRight,
  ArrowUp,
  RefreshCw,
  FolderPlus,
  Upload,
  LayoutGrid,
  List as ListIcon,
  Search,
  Trash2,
  Pencil,
  Download,
  Eye,
  Link2,
  Copy,
  MoveRight,
  ArrowUpDown,
  Loader2,
  Home,
  Cloud,
  MoreVertical,
  WifiOff,
  X,
} from 'lucide-react';
import { api, isNetworkFailure } from '../../lib/api';
import { OFFLINE_ACTION_TOOLTIP } from '../../lib/networkMonitor';
import { getCachedListing } from '../../lib/offlineCache';
import type { FileItem, RemoteInfo, TransferItemRef } from '../../types';
import { useI18n } from '../../i18n';
import { useToast } from '../../contexts/ToastContext';
import { useNetwork } from '../../contexts/NetworkContext';
import {
  buildContentUrl,
  cn,
  getParentPath,
  getPreviewCategory,
  joinRemotePath,
} from '../../lib/utils';
import { formatBytes, formatDateTime } from '../../lib/format';
import { Button, ConfirmDialog, Input, Modal, ProgressBar, Select } from '../ui';
import { FilePreviewModal } from './FilePreviewModal';
import { PublicLinkModal } from './PublicLinkModal';

export interface CrossPaneDragPayload {
  sourcePaneId: string;
  srcRemote: string;
  srcPath: string;
  items: TransferItemRef[];
}

interface FilePaneProps {
  paneId: string;
  remotes: RemoteInfo[];
  remote: string;
  path: string;
  onRemoteChange: (remote: string) => void;
  onPathChange: (path: string) => void;
  selectedItems: FileItem[];
  onSelectionChange: (items: FileItem[]) => void;
  compact?: boolean;
  refreshSignal?: number;
  onDropFromOtherPane?: (
    payload: CrossPaneDragPayload,
    dstRemote: string,
    dstPath: string
  ) => void;
  onRequestTransfer?: (mode: 'copy' | 'move', items: FileItem[]) => void;
}

type SortField = 'name' | 'size' | 'modTime' | 'type';

function useIsMobileTouch(): boolean {
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(pointer: coarse)');
    const update = () => setIsMobile(mq.matches || window.innerWidth < 768);
    update();
    window.addEventListener('resize', update);
    mq.addEventListener?.('change', update);
    return () => {
      window.removeEventListener('resize', update);
      mq.removeEventListener?.('change', update);
    };
  }, []);

  return isMobile;
}

export function FilePane({
  paneId,
  remotes,
  remote,
  path,
  onRemoteChange,
  onPathChange,
  selectedItems,
  onSelectionChange,
  compact = false,
  refreshSignal = 0,
  onDropFromOtherPane,
  onRequestTransfer,
}: FilePaneProps) {
  const { t, language } = useI18n();
  const { toast } = useToast();
  const { isOffline, reconnectTick } = useNetwork();
  const isMobileTouch = useIsMobileTouch();

  const [items, setItems] = useState<FileItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [revalidating, setRevalidating] = useState(false);
  const [hasCachedSnapshot, setHasCachedSnapshot] = useState(false);
  const [error, setError] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [filterText, setFilterText] = useState('');
  const [isRecursiveSearch, setIsRecursiveSearch] = useState(false);
  const [searchResults, setSearchResults] = useState<FileItem[] | null>(null);

  const [lastClickedIdx, setLastClickedIdx] = useState<number | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [isDragOver, setIsDragOver] = useState<'none' | 'os' | 'pane'>('none');

  // Modals
  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renameTarget, setRenameTarget] = useState<FileItem | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [previewFile, setPreviewFile] = useState<FileItem | null>(null);
  const [publicLinkTarget, setPublicLinkTarget] = useState<FileItem | null>(null);

  // Right-click / mobile action menu
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    item: FileItem;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const requestIdRef = useRef(0);
  const prevLocationRef = useRef('');
  const selectedRef = useRef<FileItem[]>(selectedItems);
  selectedRef.current = selectedItems;

  const selectedPaths = useMemo(
    () => new Set(selectedItems.map((i) => i.path)),
    [selectedItems]
  );

  const loadFiles = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    const locationKey = `${remote}::/${path}`;
    const locationChanged = prevLocationRef.current !== locationKey;
    prevLocationRef.current = locationKey;

    if (locationChanged) {
      onSelectionChange([]);
      setLastClickedIdx(null);
      setSearchResults(null);
      setIsRecursiveSearch(false);
    }

    if (!remote) {
      setItems([]);
      setHasCachedSnapshot(false);
      setLoading(false);
      setRevalidating(false);
      setError('');
      return;
    }

    setError('');

    // 1. Read IndexedDB cache first (stale-while-revalidate)
    const cached = await getCachedListing(remote, path);
    if (reqId !== requestIdRef.current) return;

    if (cached) {
      setItems(cached.items);
      setHasCachedSnapshot(true);
      setLoading(false);
    } else if (locationChanged) {
      setItems([]);
      setHasCachedSnapshot(false);
    }

    // 2. If offline, serve exclusively from IndexedDB without failing
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setLoading(false);
      setRevalidating(false);
      return;
    }

    // 3. Revalidate in background (or foreground if cold cache)
    if (cached) {
      setRevalidating(true);
    } else {
      setLoading(true);
    }

    try {
      const res = await api.listFiles(remote, path);
      if (reqId !== requestIdRef.current) return;
      setItems(res.items);
      setHasCachedSnapshot(true);
      setError('');

      // Keep valid current selections intact after background revalidation
      if (!locationChanged && selectedRef.current.length > 0) {
        const freshByPath = new Map(res.items.map((item) => [item.path, item]));
        const preserved = selectedRef.current
          .map((sel) => freshByPath.get(sel.path))
          .filter((item): item is FileItem => Boolean(item));
        if (preserved.length !== selectedRef.current.length) {
          onSelectionChange(preserved);
        }
      }
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      if (isNetworkFailure(err)) {
        // Network dropped: preserve cached items if available instead of showing an error screen
        if (!cached) {
          setItems([]);
          setHasCachedSnapshot(false);
        }
      } else {
        setError(err instanceof Error ? err.message : 'Erro ao listar arquivos.');
        if (!cached) {
          setItems([]);
          setHasCachedSnapshot(false);
        }
      }
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
        setRevalidating(false);
      }
    }
  }, [remote, path, onSelectionChange]);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles, refreshSignal, reconnectTick]);

  // Close context menu on global click
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('contextmenu', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('contextmenu', close);
    };
  }, [contextMenu]);

  const handleRecursiveSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isOffline) return;
    if (!remote || !filterText.trim()) {
      setSearchResults(null);
      setIsRecursiveSearch(false);
      return;
    }
    setLoading(true);
    setIsRecursiveSearch(true);
    try {
      const res = await api.searchFiles(remote, path, filterText.trim());
      setSearchResults(res.items);
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro na busca.', variant: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const displayedItems = useMemo(() => {
    const base = searchResults ?? items;
    const filtered =
      !searchResults && filterText.trim()
        ? base.filter((i) => i.name.toLowerCase().includes(filterText.trim().toLowerCase()))
        : base;

    return [...filtered].sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      let cmp = 0;
      if (sortField === 'name') cmp = a.name.localeCompare(b.name, undefined, { numeric: true });
      else if (sortField === 'size') cmp = a.size - b.size;
      else if (sortField === 'modTime')
        cmp = (Date.parse(a.modTime) || 0) - (Date.parse(b.modTime) || 0);
      else if (sortField === 'type') cmp = a.mimeType.localeCompare(b.mimeType);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [items, searchResults, filterText, sortField, sortDir]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const handleOpenItem = (item: FileItem) => {
    if (item.isDir) {
      setFilterText('');
      setSearchResults(null);
      onPathChange(item.path);
    } else if (isOffline) {
      toast({
        title: OFFLINE_ACTION_TOOLTIP,
        description: 'Apenas a navegação pelas pastas salvas em cache está disponível offline.',
        variant: 'warning',
      });
    } else {
      setPreviewFile(item);
    }
  };

  const handleRowClick = (item: FileItem, idx: number, e: React.MouseEvent) => {
    if (isMobileTouch) {
      if (item.isDir) {
        handleOpenItem(item);
        return;
      }
      if (compact || selectedItems.length > 0) {
        if (selectedPaths.has(item.path)) {
          onSelectionChange(selectedItems.filter((i) => i.path !== item.path));
        } else {
          onSelectionChange([...selectedItems, item]);
        }
        setLastClickedIdx(idx);
      } else {
        handleOpenItem(item);
      }
      return;
    }

    if (e.shiftKey && lastClickedIdx !== null) {
      const start = Math.min(lastClickedIdx, idx);
      const end = Math.max(lastClickedIdx, idx);
      const range = displayedItems.slice(start, end + 1);
      const merged = new Map(selectedItems.map((i) => [i.path, i]));
      for (const r of range) merged.set(r.path, r);
      onSelectionChange(Array.from(merged.values()));
    } else if (e.ctrlKey || e.metaKey) {
      if (selectedPaths.has(item.path)) {
        onSelectionChange(selectedItems.filter((i) => i.path !== item.path));
      } else {
        onSelectionChange([...selectedItems, item]);
      }
      setLastClickedIdx(idx);
    } else {
      onSelectionChange([item]);
      setLastClickedIdx(idx);
    }
  };

  const toggleCheckbox = (item: FileItem, idx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (e.shiftKey && lastClickedIdx !== null) {
      const start = Math.min(lastClickedIdx, idx);
      const end = Math.max(lastClickedIdx, idx);
      const range = displayedItems.slice(start, end + 1);
      const merged = new Map(selectedItems.map((i) => [i.path, i]));
      for (const r of range) merged.set(r.path, r);
      onSelectionChange(Array.from(merged.values()));
      return;
    }
    if (selectedPaths.has(item.path)) {
      onSelectionChange(selectedItems.filter((i) => i.path !== item.path));
    } else {
      onSelectionChange([...selectedItems, item]);
    }
    setLastClickedIdx(idx);
  };

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    if (isOffline) {
      toast({ title: OFFLINE_ACTION_TOOLTIP, variant: 'warning' });
      return;
    }
    const files = Array.from(fileList);
    if (!remote || files.length === 0) return;
    setUploadProgress(0);
    try {
      await api.uploadFiles(remote, path, files, (pct) => setUploadProgress(pct));
      toast({
        title: `${files.length} arquivo(s) enviado(s) com sucesso!`,
        variant: 'success',
      });
      await loadFiles();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro no upload.', variant: 'error' });
    } finally {
      setUploadProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleMkdir = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isOffline || !remote || !newFolderName.trim()) return;
    setBusyAction(true);
    try {
      const target = joinRemotePath(path, newFolderName.trim());
      await api.mkdir(remote, target);
      toast({ title: `Pasta "${newFolderName.trim()}" criada!`, variant: 'success' });
      setNewFolderName('');
      setMkdirOpen(false);
      await loadFiles();
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Erro ao criar pasta.',
        variant: 'error',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isOffline || !remote || !renameTarget || !renameValue.trim()) return;
    setBusyAction(true);
    try {
      await api.renameFile(remote, renameTarget.path, renameValue.trim(), renameTarget.isDir);
      toast({ title: 'Renomeado com sucesso!', variant: 'success' });
      setRenameTarget(null);
      await loadFiles();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao renomear.', variant: 'error' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteSelected = async () => {
    if (isOffline || !remote || selectedItems.length === 0) return;
    setBusyAction(true);
    try {
      await api.deleteFiles(
        remote,
        selectedItems.map((i) => ({ path: i.path, isDir: i.isDir }))
      );
      toast({ title: `${selectedItems.length} item(ns) excluído(s).`, variant: 'success' });
      onSelectionChange([]);
      setDeleteConfirmOpen(false);
      await loadFiles();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao excluir.', variant: 'error' });
    } finally {
      setBusyAction(false);
    }
  };

  // Keyboard shortcuts when pane has focus
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement
    ) {
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      onSelectionChange(displayedItems);
    } else if (e.key === 'Escape') {
      onSelectionChange([]);
      setContextMenu(null);
    } else if (e.key === 'Delete' && selectedItems.length > 0 && !isOffline) {
      e.preventDefault();
      setDeleteConfirmOpen(true);
    } else if (e.key === 'F2' && selectedItems.length === 1 && !isOffline) {
      e.preventDefault();
      setRenameTarget(selectedItems[0]);
      setRenameValue(selectedItems[0].name);
    } else if (e.key === 'Enter' && selectedItems.length === 1) {
      e.preventDefault();
      handleOpenItem(selectedItems[0]);
    } else if (e.key === 'Backspace' && path) {
      e.preventDefault();
      onPathChange(getParentPath(path));
    }
  };

  // Drag & drop (both OS upload and cross-pane cloud transfer)
  const handleItemDragStart = (e: React.DragEvent, item: FileItem) => {
    if (isOffline) {
      e.preventDefault();
      return;
    }
    const dragItems = selectedPaths.has(item.path) ? selectedItems : [item];
    const payload: CrossPaneDragPayload = {
      sourcePaneId: paneId,
      srcRemote: remote,
      srcPath: path,
      items: dragItems.map((i) => ({ path: i.path, name: i.name, isDir: i.isDir })),
    };
    e.dataTransfer.setData('application/x-cloudbridge-items', JSON.stringify(payload));
    e.dataTransfer.effectAllowed = 'copyMove';
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (isOffline) return;
    e.preventDefault();
    if (e.dataTransfer.types.includes('application/x-cloudbridge-items')) {
      setIsDragOver('pane');
      e.dataTransfer.dropEffect = 'copy';
    } else if (e.dataTransfer.types.includes('Files')) {
      setIsDragOver('os');
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver('none');
    if (isOffline) {
      toast({ title: OFFLINE_ACTION_TOOLTIP, variant: 'warning' });
      return;
    }

    const rawCross = e.dataTransfer.getData('application/x-cloudbridge-items');
    if (rawCross && onDropFromOtherPane && remote) {
      try {
        const payload = JSON.parse(rawCross) as CrossPaneDragPayload;
        if (payload.sourcePaneId !== paneId) {
          onDropFromOtherPane(payload, remote, path);
        }
      } catch {
        // ignore invalid drag data
      }
      return;
    }

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleUploadFiles(e.dataTransfer.files);
    }
  };

  const handleContextMenu = (e: React.MouseEvent, item: FileItem) => {
    e.preventDefault();
    e.stopPropagation();
    if (!selectedPaths.has(item.path)) {
      onSelectionChange([item]);
    }
    const x = Math.min(e.clientX, window.innerWidth - 210);
    const y = Math.min(e.clientY, window.innerHeight - 280);
    setContextMenu({ x, y, item });
  };

  const renderIcon = (item: FileItem) => {
    if (item.isDir) return <Folder className="h-4 w-4 shrink-0 fill-amber-400/20 text-amber-500" />;
    const cat = getPreviewCategory(item.name, item.mimeType);
    if (cat === 'image') return <ImageIcon className="h-4 w-4 shrink-0 text-emerald-500" />;
    if (cat === 'video') return <Film className="h-4 w-4 shrink-0 text-purple-500" />;
    if (cat === 'audio') return <Music className="h-4 w-4 shrink-0 text-pink-500" />;
    if (cat === 'pdf') return <FileText className="h-4 w-4 shrink-0 text-red-500" />;
    if (cat === 'text') return <FileCode className="h-4 w-4 shrink-0 text-blue-500" />;
    return <File className="h-4 w-4 shrink-0 text-slate-400" />;
  };

  const breadcrumbs = path ? path.split('/').filter(Boolean) : [];
  const allSelected = displayedItems.length > 0 && selectedItems.length === displayedItems.length;

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onDragOver={handleDragOver}
      onDragLeave={() => setIsDragOver('none')}
      onDrop={handleDrop}
      className={cn(
        'cb-surface relative flex h-full flex-col overflow-hidden rounded-lg outline-none transition-colors',
        isDragOver === 'pane' && 'border-emerald-500 ring-2 ring-emerald-500/25',
        isDragOver === 'os' && 'border-sky-500 ring-2 ring-sky-500/25'
      )}
    >
      {/* Drag overlay */}
      {isDragOver !== 'none' && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-emerald-500/10 backdrop-blur-[1px]">
          <div className="cb-surface rounded-md border-emerald-500/50 px-5 py-3 text-xs font-semibold text-[var(--signal-ok)] shadow-lg">
            {isDragOver === 'pane' ? t.transfer.dropHint : t.explorer.dropToUpload}
          </div>
        </div>
      )}

      {/* Top header */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
        <div className="flex min-w-[150px] flex-1 items-center gap-2">
          <Cloud className="h-4 w-4 shrink-0 text-[var(--signal-ok)]" />
          <Select
            value={remote}
            onChange={(e) => {
              onRemoteChange(e.target.value);
              onPathChange('');
            }}
            className="h-8 text-xs font-medium"
          >
            <option value="">{t.common.selectCloud}</option>
            {remotes.map((r) => (
              <option key={r.name} value={r.name}>
                {r.name} ({r.provider})
              </option>
            ))}
          </Select>
        </div>

        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.common.upload}
            disabled={!remote || isOffline}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => e.target.files && void handleUploadFiles(e.target.files)}
          />
          <Button
            variant="ghost"
            size="icon"
            title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.common.newFolder}
            disabled={!remote || isOffline}
            onClick={() => setMkdirOpen(true)}
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.common.refresh}
            disabled={!remote || loading || revalidating || isOffline}
            onClick={() => void loadFiles()}
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', (loading || revalidating) && 'animate-spin')}
            />
          </Button>
          <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
          <Button
            variant={viewMode === 'list' ? 'secondary' : 'ghost'}
            size="icon"
            title={t.explorer.listView}
            onClick={() => setViewMode('list')}
          >
            <ListIcon className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
            size="icon"
            title={t.explorer.gridView}
            onClick={() => setViewMode('grid')}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Breadcrumb + Search bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-3 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto font-mono text-xs">
          <button
            type="button"
            disabled={!remote || !path}
            onClick={() => onPathChange(getParentPath(path))}
            title="Pasta anterior"
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={!remote}
            onClick={() => onPathChange('')}
            className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <Home className="h-3 w-3 text-[var(--text-muted)]" />
            {remote || t.common.root}
          </button>

          {breadcrumbs.map((seg, idx) => {
            const segPath = breadcrumbs.slice(0, idx + 1).join('/');
            return (
              <React.Fragment key={segPath}>
                <ChevronRight className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                <button
                  type="button"
                  onClick={() => onPathChange(segPath)}
                  className="max-w-[140px] truncate rounded px-1.5 py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {seg}
                </button>
              </React.Fragment>
            );
          })}

          {revalidating && (
            <span className="ml-1.5 inline-flex shrink-0 items-center gap-1 rounded bg-[var(--bg-hover)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              <Loader2 className="h-2.5 w-2.5 animate-spin" />
              atualizando…
            </span>
          )}
        </div>

        <form onSubmit={handleRecursiveSearch} className="flex items-center gap-1">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <Input
              value={filterText}
              onChange={(e) => {
                setFilterText(e.target.value);
                if (!e.target.value) {
                  setSearchResults(null);
                  setIsRecursiveSearch(false);
                }
              }}
              placeholder={t.explorer.searchPlaceholder}
              className={cn('h-7 pl-8 text-xs', compact ? 'w-36' : 'w-44 sm:w-56')}
            />
          </div>
          {filterText.trim() && (
            <Button
              type="submit"
              size="xs"
              variant="secondary"
              disabled={isOffline}
              title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.explorer.recursiveSearch}
            >
              Subpastas
            </Button>
          )}
        </form>
      </div>

      {/* Upload progress bar */}
      {uploadProgress !== null && (
        <div className="border-b border-emerald-500/20 bg-[var(--signal-ok-bg)] px-3 py-2">
          <div className="mb-1 flex items-center justify-between font-mono text-xs font-medium text-[var(--signal-ok)]">
            <span>Enviando arquivos...</span>
            <span className="tabular-nums">{uploadProgress}%</span>
          </div>
          <ProgressBar value={uploadProgress} color="green" />
        </div>
      )}

      {/* Main Content — top edge NEVER shifts when selection changes */}
      <div className={cn('flex-1 overflow-auto', selectedItems.length > 0 && 'pb-14')}>
        {!remote ? (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center text-xs text-[var(--text-muted)]">
            <Cloud className="mb-2 h-8 w-8 opacity-40" />
            Selecione uma nuvem acima para explorar seus arquivos.
          </div>
        ) : loading && !hasCachedSnapshot ? (
          <div className="flex h-full items-center justify-center gap-2 p-8 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t.common.loading}
          </div>
        ) : error && !hasCachedSnapshot ? (
          <div className="p-6 text-center text-xs text-[var(--signal-danger)]">
            <p>{error}</p>
            <Button size="xs" variant="outline" className="mt-3" onClick={() => void loadFiles()}>
              Tentar novamente
            </Button>
          </div>
        ) : isOffline && !hasCachedSnapshot ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-xs text-[var(--text-muted)]">
            <WifiOff className="mb-1 h-7 w-7 opacity-50" />
            <p className="font-medium text-[var(--text-secondary)]">
              Esta pasta ainda não foi salva no cache offline.
            </p>
            {path && (
              <Button
                size="xs"
                variant="outline"
                className="mt-1"
                onClick={() => onPathChange(getParentPath(path))}
              >
                <ArrowUp className="h-3 w-3" />
                Voltar para pasta anterior
              </Button>
            )}
          </div>
        ) : displayedItems.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center text-xs text-[var(--text-muted)]">
            <Folder className="mb-2 h-8 w-8 opacity-40" />
            {filterText ? t.common.noResults : t.explorer.emptyFolder}
          </div>
        ) : viewMode === 'list' ? (
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              <tr>
                <th className="w-11 px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={(e) => onSelectionChange(e.target.checked ? displayedItems : [])}
                    className="h-4 w-4 rounded border-[var(--border-strong)] accent-emerald-500 sm:h-3.5 sm:w-3.5"
                  />
                </th>
                <th className="px-2 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort('name')}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {t.common.name}
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="w-20 px-2 py-2.5 text-right sm:w-24">
                  <button
                    type="button"
                    onClick={() => toggleSort('size')}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {t.common.size}
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                {!compact && (
                  <th className="hidden w-40 px-3 py-2.5 text-right sm:table-cell">
                    <button
                      type="button"
                      onClick={() => toggleSort('modTime')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {t.common.modified}
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                )}
                <th className="w-9 px-1.5 py-2.5 sm:hidden" aria-label="Ações" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {displayedItems.map((item, idx) => {
                const isSelected = selectedPaths.has(item.path);
                return (
                  <tr
                    key={item.path}
                    draggable={!isMobileTouch && !isOffline}
                    onDragStart={(e) => handleItemDragStart(e, item)}
                    onClick={(e) => handleRowClick(item, idx, e)}
                    onDoubleClick={() => {
                      if (!isMobileTouch) handleOpenItem(item);
                    }}
                    onContextMenu={(e) => handleContextMenu(e, item)}
                    className={cn(
                      'select-none transition-colors cursor-pointer',
                      isSelected ? 'bg-[var(--signal-ok-bg)]' : 'hover:bg-[var(--bg-subtle)]/70'
                    )}
                  >
                    <td
                      className="px-3 py-3 sm:py-2"
                      onClick={(e) => toggleCheckbox(item, idx, e)}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => undefined}
                        className="h-4 w-4 rounded border-[var(--border-strong)] accent-emerald-500 sm:h-3.5 sm:w-3.5"
                      />
                    </td>
                    <td className="max-w-0 px-2 py-3 sm:py-2">
                      <div className="flex items-center gap-2.5">
                        {renderIcon(item)}
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-[var(--text-primary)]">
                            {item.name}
                          </div>
                          {isRecursiveSearch && (
                            <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                              {item.path}
                            </div>
                          )}
                        </div>
                        {isMobileTouch && item.isDir && (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] opacity-60" />
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2 py-3 text-right font-mono text-[11px] text-[var(--text-muted)] tabular-nums sm:py-2">
                      {item.isDir ? '—' : formatBytes(item.size)}
                    </td>
                    {!compact && (
                      <td className="hidden whitespace-nowrap px-3 py-2 text-right font-mono text-[11px] text-[var(--text-muted)] tabular-nums sm:table-cell">
                        {formatDateTime(item.modTime, language)}
                      </td>
                    )}
                    <td
                      className="px-1.5 py-2 text-right sm:hidden"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleContextMenu(e, item);
                      }}
                    >
                      <button
                        type="button"
                        aria-label="Mais ações"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {displayedItems.map((item, idx) => {
              const isSelected = selectedPaths.has(item.path);
              return (
                <div
                  key={item.path}
                  draggable={!isMobileTouch && !isOffline}
                  onDragStart={(e) => handleItemDragStart(e, item)}
                  onClick={(e) => handleRowClick(item, idx, e)}
                  onDoubleClick={() => {
                    if (!isMobileTouch) handleOpenItem(item);
                  }}
                  onContextMenu={(e) => handleContextMenu(e, item)}
                  className={cn(
                    'group relative flex select-none flex-col items-center rounded-md border p-3 text-center transition-colors cursor-pointer',
                    isSelected
                      ? 'border-emerald-500/60 bg-[var(--signal-ok-bg)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]'
                  )}
                >
                  <div
                    onClick={(e) => toggleCheckbox(item, idx, e)}
                    className="absolute left-1 top-1 flex h-8 w-8 items-center justify-center rounded"
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => undefined}
                      className="h-4 w-4 rounded border-[var(--border-strong)] accent-emerald-500 sm:h-3.5 sm:w-3.5"
                    />
                  </div>
                  <button
                    type="button"
                    aria-label="Mais ações"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleContextMenu(e, item);
                    }}
                    className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] sm:hidden"
                  >
                    <MoreVertical className="h-3.5 w-3.5" />
                  </button>
                  <div className="mb-2 mt-2 flex h-10 w-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                    {renderIcon(item)}
                  </div>
                  <div className="w-full truncate text-xs font-medium text-[var(--text-primary)]">
                    {item.name}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
                    {item.isDir ? 'DIR' : formatBytes(item.size)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Docked Selection Action Bar — overlaid at bottom so items above NEVER shift */}
      {selectedItems.length > 0 && (
        <div className="absolute inset-x-0 bottom-[29px] z-20 flex items-center justify-between gap-2 border-t border-emerald-500/30 bg-[var(--bg-surface)]/95 px-3 py-2 text-xs shadow-lg backdrop-blur-md">
          <div className="flex shrink-0 items-center gap-2">
            <span className="font-mono font-semibold text-[var(--signal-ok)] tabular-nums">
              {t.explorer.selectedCount.replace('{count}', String(selectedItems.length))}
            </span>
            <button
              type="button"
              onClick={() => onSelectionChange([])}
              title="Limpar seleção"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-1 overflow-x-auto">
            {selectedItems.length === 1 && !selectedItems[0].isDir && (
              <>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={isOffline}
                  title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.common.preview}
                  onClick={() => setPreviewFile(selectedItems[0])}
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span className={compact ? 'hidden' : 'hidden sm:inline'}>{t.common.preview}</span>
                </Button>
                {isOffline ? (
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled
                    title={OFFLINE_ACTION_TOOLTIP}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span className={compact ? 'hidden' : 'hidden sm:inline'}>
                      {t.common.download}
                    </span>
                  </Button>
                ) : (
                  <a
                    href={buildContentUrl(remote, selectedItems[0].path, true)}
                    className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span className={compact ? 'hidden' : 'hidden sm:inline'}>
                      {t.common.download}
                    </span>
                  </a>
                )}
              </>
            )}
            {selectedItems.length === 1 && (
              <>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={isOffline}
                  title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.common.rename}
                  onClick={() => {
                    setRenameTarget(selectedItems[0]);
                    setRenameValue(selectedItems[0].name);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span className={compact ? 'hidden' : 'hidden sm:inline'}>{t.common.rename}</span>
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={isOffline}
                  title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.common.publicLink}
                  onClick={() => setPublicLinkTarget(selectedItems[0])}
                >
                  <Link2 className="h-3.5 w-3.5" />
                  <span className={compact ? 'hidden' : 'hidden sm:inline'}>
                    {t.common.publicLink}
                  </span>
                </Button>
              </>
            )}
            {onRequestTransfer && (
              <>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={isOffline}
                  title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.common.copy}
                  onClick={() => onRequestTransfer('copy', selectedItems)}
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{t.common.copy}</span>
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={isOffline}
                  title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.common.move}
                  onClick={() => onRequestTransfer('move', selectedItems)}
                >
                  <MoveRight className="h-3.5 w-3.5" />
                  <span>{t.common.move}</span>
                </Button>
              </>
            )}
            <Button
              size="xs"
              variant="ghost"
              disabled={isOffline}
              title={isOffline ? OFFLINE_ACTION_TOOLTIP : t.common.delete}
              className="text-[var(--signal-danger)] enabled:hover:bg-[var(--signal-danger-bg)]"
              onClick={() => setDeleteConfirmOpen(true)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className={compact ? 'hidden' : 'hidden sm:inline'}>{t.common.delete}</span>
            </Button>
          </div>
        </div>
      )}

      {/* Footer status */}
      <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-3 py-1.5 font-mono text-[10px] text-[var(--text-muted)]">
        <span className="flex items-center gap-2">
          <span>{displayedItems.length} item(ns)</span>
          {isOffline && hasCachedSnapshot && (
            <span className="text-[var(--signal-warn)]">• cache offline</span>
          )}
        </span>
        {isMobileTouch ? (
          <span className="truncate">Toque para abrir • Caixa p/ selecionar</span>
        ) : (
          !compact && <span className="hidden truncate md:inline">{t.explorer.shortcutsHint}</span>
        )}
      </div>

      {/* Right-click Context Menu */}
      {contextMenu && (
        <div
          style={{ top: contextMenu.y, left: contextMenu.x }}
          className="cb-surface fixed z-50 w-48 overflow-hidden rounded-md py-1 shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            disabled={!contextMenu.item.isDir && isOffline}
            title={!contextMenu.item.isDir && isOffline ? OFFLINE_ACTION_TOOLTIP : undefined}
            onClick={() => {
              handleOpenItem(contextMenu.item);
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2.5 px-3 py-2 text-xs text-[var(--text-primary)] enabled:hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <Eye className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            {contextMenu.item.isDir ? 'Abrir pasta' : t.common.preview}
          </button>

          {!contextMenu.item.isDir &&
            (isOffline ? (
              <button
                type="button"
                disabled
                title={OFFLINE_ACTION_TOOLTIP}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-xs text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Download className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                {t.common.download}
              </button>
            ) : (
              <a
                href={buildContentUrl(remote, contextMenu.item.path, true)}
                onClick={() => setContextMenu(null)}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <Download className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                {t.common.download}
              </a>
            ))}

          <button
            type="button"
            disabled={isOffline}
            title={isOffline ? OFFLINE_ACTION_TOOLTIP : undefined}
            onClick={() => {
              setRenameTarget(contextMenu.item);
              setRenameValue(contextMenu.item.name);
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2.5 px-3 py-2 text-xs text-[var(--text-primary)] enabled:hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <Pencil className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            {t.common.rename}
          </button>

          {onRequestTransfer && (
            <>
              <button
                type="button"
                disabled={isOffline}
                title={isOffline ? OFFLINE_ACTION_TOOLTIP : undefined}
                onClick={() => {
                  onRequestTransfer(
                    'copy',
                    selectedItems.length ? selectedItems : [contextMenu.item]
                  );
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-xs text-[var(--text-primary)] enabled:hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                Copiar para nuvem...
              </button>
              <button
                type="button"
                disabled={isOffline}
                title={isOffline ? OFFLINE_ACTION_TOOLTIP : undefined}
                onClick={() => {
                  onRequestTransfer(
                    'move',
                    selectedItems.length ? selectedItems : [contextMenu.item]
                  );
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-xs text-[var(--text-primary)] enabled:hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                <MoveRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                Mover para nuvem...
              </button>
            </>
          )}

          <button
            type="button"
            disabled={isOffline}
            title={isOffline ? OFFLINE_ACTION_TOOLTIP : undefined}
            onClick={() => {
              setPublicLinkTarget(contextMenu.item);
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2.5 px-3 py-2 text-xs text-[var(--text-primary)] enabled:hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <Link2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            {t.common.publicLink}
          </button>

          <div className="my-1 border-t border-[var(--border-subtle)]" />

          <button
            type="button"
            disabled={isOffline}
            title={isOffline ? OFFLINE_ACTION_TOOLTIP : undefined}
            onClick={() => {
              setDeleteConfirmOpen(true);
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2.5 px-3 py-2 text-xs text-[var(--signal-danger)] enabled:hover:bg-[var(--signal-danger-bg)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t.common.delete}
          </button>
        </div>
      )}

      {/* New Folder Modal */}
      <Modal
        open={mkdirOpen}
        onClose={() => setMkdirOpen(false)}
        size="sm"
        title={t.common.newFolder}
        footer={
          <>
            <Button variant="outline" onClick={() => setMkdirOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form={`mkdir-form-${paneId}`} loading={busyAction}>
              Criar
            </Button>
          </>
        }
      >
        <form id={`mkdir-form-${paneId}`} onSubmit={handleMkdir}>
          <Input
            autoFocus
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder={t.explorer.newFolderPrompt}
            required
          />
        </form>
      </Modal>

      {/* Rename Modal */}
      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        size="sm"
        title={t.common.rename}
        footer={
          <>
            <Button variant="outline" onClick={() => setRenameTarget(null)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form={`rename-form-${paneId}`} loading={busyAction}>
              {t.common.save}
            </Button>
          </>
        }
      >
        <form id={`rename-form-${paneId}`} onSubmit={handleRename}>
          <Input
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            placeholder={t.explorer.renamePrompt}
            required
          />
        </form>
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        onConfirm={() => void handleDeleteSelected()}
        title={t.explorer.deleteConfirmTitle}
        description={t.explorer.deleteConfirmDesc.replace('{count}', String(selectedItems.length))}
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        danger
        loading={busyAction}
      />

      {/* Rich File Preview */}
      <FilePreviewModal
        open={Boolean(previewFile)}
        onClose={() => setPreviewFile(null)}
        remote={remote}
        file={previewFile}
      />

      {/* Public Link */}
      <PublicLinkModal
        open={Boolean(publicLinkTarget)}
        onClose={() => setPublicLinkTarget(null)}
        remote={remote}
        path={publicLinkTarget?.path || ''}
        itemName={publicLinkTarget?.name || ''}
      />
    </div>
  );
}
