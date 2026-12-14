import React, { useState } from 'react';
import { Upload, FileText, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { api } from '../../lib/api';
import { Button, Modal, Textarea, Badge, Switch } from '../ui';
import { useToast } from '../../contexts/ToastContext';

interface ImportConfigModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

export function ImportConfigModal({ open, onClose, onImported }: ImportConfigModalProps) {
  const { toast } = useToast();
  const [content, setContent] = useState('');
  const [preview, setPreview] = useState<
    Array<{ name: string; type: string; exists: boolean; paramCount: number }>
  >([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [overwrite, setOverwrite] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [importing, setImporting] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setContent(text);
    await analyze(text);
  };

  const analyze = async (raw: string) => {
    if (!raw.trim()) {
      setPreview([]);
      return;
    }
    setAnalyzing(true);
    try {
      const res = await api.previewImportConf(raw);
      setPreview(res.remotes);
      setSelected(new Set(res.remotes.map((r) => r.name)));
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao analisar arquivo.', variant: 'error' });
    } finally {
      setAnalyzing(false);
    }
  };

  const toggleSelect = (name: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const handleImport = async () => {
    if (!content.trim()) return;
    setImporting(true);
    try {
      const res = await api.importConf(
        content,
        overwrite,
        preview.length > 0 ? Array.from(selected) : undefined
      );
      toast({
        title: `Importação concluída: ${res.imported.length} importada(s)`,
        description:
          res.skipped.length > 0
            ? `${res.skipped.length} ignorada(s) por já existir(em).`
            : res.failed.length > 0
              ? `${res.failed.length} com erro.`
              : undefined,
        variant: res.failed.length > 0 ? 'warning' : 'success',
      });
      setContent('');
      setPreview([]);
      onImported();
      onClose();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Falha na importação.', variant: 'error' });
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Importar rclone.conf"
      description="Envie ou cole seu arquivo rclone.conf existente. Suas credenciais são salvas diretamente no rclone e nunca exibidas novamente."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            onClick={() => void handleImport()}
            loading={importing}
            disabled={!content.trim() || (preview.length > 0 && selected.size === 0)}
          >
            Importar {preview.length > 0 ? `(${selected.size})` : ''}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-5 text-center transition-colors hover:border-blue-400 dark:border-slate-700 dark:bg-slate-800/40">
          <Upload className="h-6 w-6 text-blue-600 dark:text-blue-400" />
          <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Clique para selecionar um arquivo <code className="font-mono">rclone.conf</code>
          </div>
          <div className="text-xs text-slate-500">Ou cole o conteúdo diretamente abaixo</div>
          <input type="file" accept=".conf,.ini,.txt" onChange={handleFileChange} className="hidden" />
        </label>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Conteúdo do rclone.conf
            </label>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              loading={analyzing}
              onClick={() => void analyze(content)}
              disabled={!content.trim()}
            >
              <FileText className="h-3.5 w-3.5" />
              Analisar nuvens
            </Button>
          </div>
          <Textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={'[meu-gdrive]\ntype = drive\ntoken = {"access_token":...}'}
            className="min-h-[140px] font-mono text-xs"
          />
        </div>

        {preview.length > 0 && (
          <div className="space-y-2.5 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Nuvens detectadas ({preview.length})
              </span>
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <Switch checked={overwrite} onChange={setOverwrite} />
                Sobrescrever existentes
              </label>
            </div>
            <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
              {preview.map((item) => (
                <label
                  key={item.name}
                  className="flex cursor-pointer items-center justify-between py-2 text-xs"
                >
                  <span className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={selected.has(item.name)}
                      onChange={() => toggleSelect(item.name)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="font-medium text-slate-900 dark:text-slate-100">{item.name}</span>
                    <Badge variant="neutral">{item.type}</Badge>
                  </span>
                  {item.exists ? (
                    <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Já existe
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Nova
                    </span>
                  )}
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
