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
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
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
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-medium text-white hover:bg-blue-700"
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
            className="max-h-[65vh] max-w-full rounded-lg object-contain shadow-xs"
          />
        )}

        {category === 'video' && (
          <video
            src={inlineUrl}
            controls
            autoPlay={false}
            className="max-h-[65vh] w-full rounded-lg bg-black"
          />
        )}

        {category === 'audio' && (
          <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-8 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate max-w-full">
              {file.name}
            </div>
            <audio src={inlineUrl} controls className="w-full" />
          </div>
        )}

        {category === 'pdf' && (
          <iframe
            src={inlineUrl}
            title={file.name}
            className="h-[68vh] w-full rounded-lg border border-slate-200 dark:border-slate-800"
          />
        )}

        {category === 'text' && (
          <div className="w-full">
            {loadingText ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin" />
                Carregando arquivo...
              </div>
            ) : textError ? (
              <div className="rounded-lg bg-amber-50 p-4 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                {textError}
              </div>
            ) : (
              <pre className="max-h-[65vh] overflow-auto rounded-xl border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 dark:border-slate-800">
                {textContent}
              </pre>
            )}
          </div>
        )}

        {category === 'unsupported' && (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <FileQuestion className="h-12 w-12 text-slate-400" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Pré-visualização não disponível para este tipo de arquivo.
            </p>
            <a
              href={downloadUrl}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700"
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
