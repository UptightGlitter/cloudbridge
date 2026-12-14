import React, { useEffect, useState } from 'react';
import { Link2, Copy, Check, ExternalLink, AlertCircle, Loader2 } from 'lucide-react';
import { api } from '../../lib/api';
import { Button, Input, Modal } from '../ui';
import { useToast } from '../../contexts/ToastContext';

interface PublicLinkModalProps {
  open: boolean;
  onClose: () => void;
  remote: string;
  path: string;
  itemName: string;
}

export function PublicLinkModal({ open, onClose, remote, path, itemName }: PublicLinkModalProps) {
  const { toast } = useToast();
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !remote || !path) return;
    let canceled = false;
    setLoading(true);
    setError('');
    setUrl('');
    setCopied(false);

    api
      .publicLink(remote, path)
      .then((res) => {
        if (!canceled) setUrl(res.url);
      })
      .catch((err) => {
        if (!canceled) setError(err instanceof Error ? err.message : 'Não foi possível gerar o link.');
      })
      .finally(() => {
        if (!canceled) setLoading(false);
      });

    return () => {
      canceled = true;
    };
  }, [open, remote, path]);

  const handleCopy = async () => {
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    toast({ title: 'Link público copiado!', variant: 'success' });
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title="Link Público"
      description={`Compartilhamento de "${itemName}" em ${remote}:`}
      footer={
        <Button variant="outline" onClick={onClose}>
          Fechar
        </Button>
      }
    >
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin" />
          Gerando link público no provedor...
        </div>
      ) : error ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <Link2 className="h-4 w-4 text-blue-600" />
            Qualquer pessoa com este link poderá acessar o item (conforme política do provedor):
          </div>
          <div className="flex gap-2">
            <Input value={url} readOnly className="font-mono text-xs" />
            <Button onClick={() => void handleCopy()}>
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Copiado' : 'Copiar'}
            </Button>
          </div>
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Abrir link em nova aba
          </a>
        </div>
      )}
    </Modal>
  );
}
