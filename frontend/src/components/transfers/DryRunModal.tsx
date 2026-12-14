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
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs">
          <span className="font-mono font-semibold text-[var(--text-primary)]">{result.srcFs}</span>
          <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span className="font-mono font-semibold text-[var(--text-primary)]">{result.dstFs}</span>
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
          <div className="space-y-1.5 rounded-lg border border-[var(--signal-warn)]/30 bg-[var(--signal-warn-bg)] p-3 text-xs text-[var(--signal-warn)]">
            {result.warnings.map((w, i) => (
              <div key={i} className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {/* Counters — hairline strip */}
        <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border-subtle)] overflow-hidden rounded-lg border border-[var(--border-subtle)] sm:grid-cols-4 sm:divide-y-0">
          <button
            type="button"
            onClick={() => setFilter(filter === 'copy' ? 'all' : 'copy')}
            className={`p-3 text-left transition-colors cursor-pointer ${
              filter === 'copy' ? 'bg-[var(--bg-hover)]' : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--signal-ok)]">
              <FilePlus className="h-3.5 w-3.5" />
              Novos
            </div>
            <div className="mt-1 font-mono text-xl font-semibold text-[var(--text-primary)] tabular-nums">
              {result.summary.copyCount}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setFilter(filter === 'update' ? 'all' : 'update')}
            className={`p-3 text-left transition-colors cursor-pointer ${
              filter === 'update' ? 'bg-[var(--bg-hover)]' : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--signal-info)]">
              <RefreshCw className="h-3.5 w-3.5" />
              Atualizar
            </div>
            <div className="mt-1 font-mono text-xl font-semibold text-[var(--text-primary)] tabular-nums">
              {result.summary.updateCount}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setFilter(filter === 'delete' ? 'all' : 'delete')}
            className={`p-3 text-left transition-colors cursor-pointer ${
              filter === 'delete' ? 'bg-[var(--bg-hover)]' : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--signal-danger)]">
              <Trash2 className="h-3.5 w-3.5" />
              Excluir no destino
            </div>
            <div className="mt-1 font-mono text-xl font-semibold text-[var(--text-primary)] tabular-nums">
              {result.summary.deleteCount}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setFilter(filter === 'skip' ? 'all' : 'skip')}
            className={`p-3 text-left transition-colors cursor-pointer ${
              filter === 'skip' ? 'bg-[var(--bg-hover)]' : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
              <SkipForward className="h-3.5 w-3.5" />
              Ignorados
            </div>
            <div className="mt-1 font-mono text-xl font-semibold text-[var(--text-primary)] tabular-nums">
              {result.summary.skipCount}
            </div>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
          <span>
            Volume a transferir:{' '}
            <strong className="font-mono text-[var(--text-primary)] tabular-nums">
              {formatBytes(result.summary.totalTransferBytes)}
            </strong>
            {result.summary.totalDeleteBytes > 0 && (
              <>
                {' • '}Volume a excluir:{' '}
                <strong className="font-mono text-[var(--signal-danger)] tabular-nums">
                  {formatBytes(result.summary.totalDeleteBytes)}
                </strong>
              </>
            )}
          </span>
          {filter !== 'all' && (
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="text-[var(--signal-info)] hover:underline cursor-pointer"
            >
              Mostrar todos ({result.entries.length})
            </button>
          )}
        </div>

        {/* Entries list */}
        <div className="max-h-72 overflow-auto rounded-lg border border-[var(--border-subtle)]">
          {filteredEntries.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--text-muted)]">
              Nenhuma ação correspondente a este filtro.
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-[var(--bg-subtle)] text-[11px] text-[var(--text-muted)]">
                <tr className="border-b border-[var(--border-subtle)]">
                  <th className="px-3 py-2 font-medium">Ação</th>
                  <th className="px-3 py-2 font-medium">Arquivo</th>
                  <th className="px-3 py-2 text-right font-medium">Tamanho</th>
                  <th className="px-3 py-2 font-medium">Motivo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredEntries.map((entry, idx) => (
                  <tr key={`${entry.path}-${idx}`} className="hover:bg-[var(--bg-hover)]/50">
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      {entry.action === 'copy' && <Badge variant="green">Copiar</Badge>}
                      {entry.action === 'move' && <Badge variant="purple">Mover</Badge>}
                      {entry.action === 'update' && <Badge variant="blue">Atualizar</Badge>}
                      {entry.action === 'delete' && <Badge variant="red">Excluir</Badge>}
                      {entry.action === 'skip' && <Badge variant="neutral">Ignorar</Badge>}
                    </td>
                    <td className="max-w-xs truncate px-3 py-1.5 font-mono text-[11px] text-[var(--text-primary)]">
                      {entry.path}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                      {formatBytes(entry.size)}
                    </td>
                    <td className="px-3 py-1.5 text-[var(--text-secondary)]">{entry.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {result.truncated && (
          <p className="text-[11px] text-[var(--text-muted)]">
            Exibindo os primeiros 500 itens da simulação. O resumo acima reflete todos os arquivos.
          </p>
        )}
      </div>
    </Modal>
  );
}
