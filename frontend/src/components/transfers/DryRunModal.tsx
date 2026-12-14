import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FilePlus,
  RefreshCw,
  Trash2,
  SkipForward,
  Play,
  ArrowRight,
} from 'lucide-react';
import type { DryRunResult } from '../../types';
import { formatBytes } from '../../lib/format';
import { Badge, Button, Modal } from '../ui';

interface DryRunModalProps {
  open: boolean;
  onClose: () => void;
  result: DryRunResult | null;
  onConfirmExecute: () => void;
  executing?: boolean;
}

export function DryRunModal({
  open,
  onClose,
  result,
  onConfirmExecute,
  executing = false,
}: DryRunModalProps) {
  const [filter, setFilter] = useState<'all' | 'copy' | 'update' | 'delete' | 'skip'>('all');

  const filteredEntries = useMemo(() => {
    if (!result) return [];
    if (filter === 'all') return result.entries;
    if (filter === 'copy') return result.entries.filter((e) => e.action === 'copy' || e.action === 'move');
    return result.entries.filter((e) => e.action === filter);
  }, [result, filter]);

  if (!result) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Resultado da Simulação (Dry-Run)"
      description="Nenhum arquivo foi modificado ainda. Revise o que será executado:"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={executing}>
            Voltar e Ajustar
          </Button>
          <Button
            variant={result.summary.deleteCount > 0 ? 'danger' : 'primary'}
            onClick={onConfirmExecute}
            loading={executing}
          >
            <Play className="h-4 w-4" />
            Confirmar e Executar Agora
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Route summary */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/60">
          <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">{result.srcFs}</span>
          <ArrowRight className="h-4 w-4 text-blue-500" />
          <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">{result.dstFs}</span>
          <Badge variant="blue" className="ml-auto uppercase">
            {result.mode}
          </Badge>
          {result.rcloneValidated && (
            <Badge variant="green">
              <CheckCircle2 className="h-3 w-3" />
              Validado pelo rclone
            </Badge>
          )}
        </div>

        {/* Warnings */}
        {result.warnings.length > 0 && (
          <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            {result.warnings.map((w, i) => (
              <div key={i} className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {/* Counters */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => setFilter(filter === 'copy' ? 'all' : 'copy')}
            className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-left transition-all hover:shadow-xs dark:border-emerald-900/60 dark:bg-emerald-950/30 cursor-pointer"
          >
            <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <FilePlus className="h-3.5 w-3.5" />
              Novos
            </div>
            <div className="mt-1 text-xl font-bold text-emerald-900 tabular-nums dark:text-emerald-100">
              {result.summary.copyCount}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setFilter(filter === 'update' ? 'all' : 'update')}
            className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-left transition-all hover:shadow-xs dark:border-blue-900/60 dark:bg-blue-950/30 cursor-pointer"
          >
            <div className="flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-300">
              <RefreshCw className="h-3.5 w-3.5" />
              Atualizar
            </div>
            <div className="mt-1 text-xl font-bold text-blue-900 tabular-nums dark:text-blue-100">
              {result.summary.updateCount}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setFilter(filter === 'delete' ? 'all' : 'delete')}
            className="rounded-xl border border-red-200 bg-red-50/70 p-3 text-left transition-all hover:shadow-xs dark:border-red-900/60 dark:bg-red-950/30 cursor-pointer"
          >
            <div className="flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-300">
              <Trash2 className="h-3.5 w-3.5" />
              Excluir no destino
            </div>
            <div className="mt-1 text-xl font-bold text-red-900 tabular-nums dark:text-red-100">
              {result.summary.deleteCount}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setFilter(filter === 'skip' ? 'all' : 'skip')}
            className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-left transition-all hover:shadow-xs dark:border-slate-800 dark:bg-slate-800/50 cursor-pointer"
          >
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              <SkipForward className="h-3.5 w-3.5" />
              Ignorados
            </div>
            <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
              {result.summary.skipCount}
            </div>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
          <span>
            Volume a transferir:{' '}
            <strong className="text-slate-900 dark:text-slate-100 tabular-nums">
              {formatBytes(result.summary.totalTransferBytes)}
            </strong>
            {result.summary.totalDeleteBytes > 0 && (
              <>
                {' • '}Volume a excluir:{' '}
                <strong className="text-red-600 dark:text-red-400 tabular-nums">
                  {formatBytes(result.summary.totalDeleteBytes)}
                </strong>
              </>
            )}
          </span>
          {filter !== 'all' && (
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
            >
              Mostrar todos ({result.entries.length})
            </button>
          )}
        </div>

        {/* Entries list */}
        <div className="max-h-72 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
          {filteredEntries.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Nenhuma ação correspondente a este filtro.
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-[11px] text-slate-500 dark:bg-slate-900 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2">Ação</th>
                  <th className="px-3 py-2">Arquivo</th>
                  <th className="px-3 py-2 text-right">Tamanho</th>
                  <th className="px-3 py-2">Motivo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredEntries.map((entry, idx) => (
                  <tr key={`${entry.path}-${idx}`}>
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      {entry.action === 'copy' && <Badge variant="green">Copiar</Badge>}
                      {entry.action === 'move' && <Badge variant="purple">Mover</Badge>}
                      {entry.action === 'update' && <Badge variant="blue">Atualizar</Badge>}
                      {entry.action === 'delete' && <Badge variant="red">Excluir</Badge>}
                      {entry.action === 'skip' && <Badge variant="neutral">Ignorar</Badge>}
                    </td>
                    <td className="max-w-xs truncate px-3 py-1.5 font-mono text-[11px] text-slate-800 dark:text-slate-200">
                      {entry.path}
                    </td>
                    <td className="px-3 py-1.5 text-right text-slate-500 tabular-nums whitespace-nowrap">
                      {formatBytes(entry.size)}
                    </td>
                    <td className="px-3 py-1.5 text-slate-500 dark:text-slate-400">{entry.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {result.truncated && (
          <p className="text-[11px] text-slate-500">
            Exibindo os primeiros 500 itens da simulação. O resumo acima reflete todos os arquivos.
          </p>
        )}
      </div>
    </Modal>
  );
}
