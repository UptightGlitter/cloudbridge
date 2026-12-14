import React, { useEffect, useState } from 'react';
import { Download, Copy, Check, FileQuestion, Loader2, ExternalLink } from 'lucide-react';
import type { FileItem } from '../../types';
import { buildContentUrl, getPreviewCategory } from '../../lib/utils';
import { formatBytes } from '../../lib/format';
import { Button, Modal } from '../ui';
import { useToast } from '../../contexts/ToastContext';

interface FilePreviewModalProps {
  open: boolean;
  onClose: () => void;
  remote: string;
  file: FileItem | null;
}

export function FilePreviewModal({ open, onClose, remote, file }: FilePreviewModalProps) {
  const { toast } = useToast();
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loadingText, setLoadingText] = useState(false);
  const [textError, setTextError] = useState('');
  const [copied, setCopied] = useState(false);

  const category = file ? getPreviewCategory(file.name, file.mimeType) : 'unsupported';
  const inlineUrl = file ? buildContentUrl(remote, file.path, false) : '';
  const downloadUrl = file ? buildContentUrl(remote, file.path, true) : '';

  useEffect(() => {
    if (!open || !file || category !== 'text') {
      setTextContent(null);
      setTextError('');
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setTextError('Arquivo de texto muito grande para pré-visualização direta (> 2 MB). Faça o download.');
      return;
    }

    let canceled = false;
    setLoadingText(true);
    setTextError('');
    fetch(inlineUrl, { credentials: 'include' })
      .then((res) => {
        if (!res.ok) throw new Error('Falha ao carregar conteúdo do arquivo.');
        return res.text();
      })
      .then((txt) => {
        if (!canceled) setTextContent(txt);
      })
      .catch((err) => {
        if (!canceled) setTextError(err instanceof Error ? err.message : 'Erro ao carregar texto.');
      })
      .finally(() => {
        if (!canceled) setLoadingText(false);
      });

    return () => {
      canceled = true;
    };
  }, [open, file, category, inlineUrl]);

  if (!file) return null;

  const handleCopyText = async () => {
    if (!textContent) return;
    await navigator.clipboard.writeText(textContent);
    setCopied(true);
    toast({ title: 'Conteúdo copiado!', variant: 'success' });
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={file.name}
      description={`${remote}:/${file.path} • ${formatBytes(file.size)}`}
      footer={
        <div className="flex w-full items-center justify-between">
          <div className="flex items-center gap-2">
            {category === 'text' && textContent !== null && (
              <Button variant="outline" size="sm" onClick={() => void handleCopyText()}>
                {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Copiado' : 'Copiar texto'}
              </Button>
            )}
            <a
              href={inlineUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Abrir em nova aba
            </a>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>
              Fechar
            </Button>
            <a
              href={downloadUrl}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--accent-ink)] px-3 text-xs font-medium text-[var(--accent-ink-fg)] transition-colors hover:bg-[var(--accent-ink-hover)]"
            >
              <Download className="h-3.5 w-3.5" />
              Baixar
            </a>
          </div>
        </div>
      }
    >
      <div className="flex min-h-[300px] items-center justify-center">
        {category === 'image' && (
          <img
            src={inlineUrl}
            alt={file.name}
            className="max-h-[65vh] max-w-full rounded-md object-contain"
          />
        )}

        {category === 'video' && (
          <video
            src={inlineUrl}
            controls
            autoPlay={false}
            className="max-h-[65vh] w-full rounded-md bg-black"
          />
        )}

        {category === 'audio' && (
          <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-8">
            <div className="max-w-full truncate text-sm font-medium text-[var(--text-primary)]">
              {file.name}
            </div>
            <audio src={inlineUrl} controls className="w-full" />
          </div>
        )}

        {category === 'pdf' && (
          <iframe
            src={inlineUrl}
            title={file.name}
            className="h-[68vh] w-full rounded-md border border-[var(--border-subtle)]"
          />
        )}

        {category === 'text' && (
          <div className="w-full">
            {loadingText ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-[var(--text-muted)]">
                <Loader2 className="h-4 w-4 animate-spin" />
                Carregando arquivo...
              </div>
            ) : textError ? (
              <div className="rounded-md border border-[var(--signal-warn)]/30 bg-[var(--signal-warn-bg)] p-4 text-sm text-[var(--signal-warn)]">
                {textError}
              </div>
            ) : (
              <pre className="max-h-[65vh] overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[#09090b] p-4 font-mono text-xs leading-relaxed text-zinc-100">
                {textContent}
              </pre>
            )}
          </div>
        )}

        {category === 'unsupported' && (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <FileQuestion className="h-10 w-10 text-[var(--text-muted)]" />
            <p className="text-sm font-medium text-[var(--text-secondary)]">
              Pré-visualização não disponível para este tipo de arquivo.
            </p>
            <a
              href={downloadUrl}
              className="inline-flex h-9 items-center gap-2 rounded-md bg-[var(--accent-ink)] px-4 text-sm font-medium text-[var(--accent-ink-fg)] transition-colors hover:bg-[var(--accent-ink-hover)]"
            >
              <Download className="h-4 w-4" />
              Baixar arquivo
            </a>
          </div>
        )}
      </div>
    </Modal>
  );
}
