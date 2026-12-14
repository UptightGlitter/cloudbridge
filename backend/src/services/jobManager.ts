import crypto from 'node:crypto';
import { db, getSettings } from '../db/database.js';
import {
  rclone,
  buildFsString,
  joinPath,
  normalizePath,
  normalizeRemoteName,
  type RcloneTransferConfig,
  type RcloneTransferFilter,
  type RcloneListItem,
} from './rcloneClient.js';
import { AppError, sanitizeErrorString } from '../utils/errors.js';

export type TransferMode = 'copy' | 'move' | 'sync' | 'mirror';
export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'canceled';

export interface TransferItemRef {
  path: string;
  name: string;
  isDir: boolean;
}

export interface TransferOptions {
  transfers?: number;
  checkers?: number;
  bufferSizeMb?: number;
  multiThreadStreams?: number;
  fastList?: boolean;
  bwlimit?: string;
  include?: string[];
  exclude?: string[];
  ignoreExisting?: boolean;
  checksum?: boolean;
}

export interface TransferJob {
  id: string;
  mode: TransferMode;
  status: JobStatus;
  srcRemote: string;
  srcPath: string;
  dstRemote: string;
  dstPath: string;
  items: TransferItemRef[] | null;
  options: TransferOptions;
  rcloneJobId: number | null;
  rcloneGroup: string | null;
  progress: number;
  speed: number;
  avgSpeed: number;
  eta: number | null;
  bytesTransferred: number;
  bytesTotal: number;
  transfersDone: number;
  transfersTotal: number;
  currentFiles: Array<{ name: string; percentage: number; speed: number; size: number; bytes: number }>;
  errorsCount: number;
  errorLog: string;
  scheduleId: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface DryRunEntry {
  path: string;
  size: number;
  action: 'copy' | 'update' | 'delete' | 'skip' | 'move';
  reason?: string;
}

export interface DryRunResult {
  mode: TransferMode;
  srcFs: string;
  dstFs: string;
  summary: {
    copyCount: number;
    updateCount: number;
    deleteCount: number;
    skipCount: number;
    totalTransferBytes: number;
    totalDeleteBytes: number;
  };
  entries: DryRunEntry[];
  truncated: boolean;
  rcloneValidated: boolean;
  warnings: string[];
}

export interface SseEvent {
  type: 'job:created' | 'job:update' | 'job:completed' | 'job:failed' | 'job:canceled' | 'heartbeat';
  data: unknown;
}

type SseListener = (event: SseEvent) => void;
type JobDoneCallback = (job: TransferJob) => void;

interface JobRow {
  id: string;
  mode: string;
  status: string;
  src_remote: string;
  src_path: string;
  dst_remote: string;
  dst_path: string;
  items_json: string | null;
  options_json: string;
  rclone_job_id: number | null;
  rclone_group: string | null;
  progress: number;
  speed: number;
  avg_speed: number | null;
  eta: number | null;
  bytes_transferred: number;
  bytes_total: number;
  transfers_done: number;
  transfers_total: number;
  current_files_json: string;
  errors_count: number;
  error_log: string;
  schedule_id: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

function computeAvgSpeed(
  bytesTransferred: number,
  startedAt: string | null,
  endIso: string | null,
  fallbackSpeed = 0
): number {
  if (bytesTransferred > 0 && startedAt) {
    const startMs = Date.parse(startedAt);
    const endMs = endIso ? Date.parse(endIso) : Date.now();
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
      const elapsedSec = Math.max(0.5, (endMs - startMs) / 1000);
      return bytesTransferred / elapsedSec;
    }
  }
  return fallbackSpeed > 0 ? fallbackSpeed : 0;
}

function rowToJob(row: JobRow): TransferJob {
  const storedAvg = typeof row.avg_speed === 'number' && row.avg_speed > 0 ? row.avg_speed : 0;
  const computedAvg =
    storedAvg > 0
      ? storedAvg
      : computeAvgSpeed(
          row.bytes_transferred,
          row.started_at,
          row.finished_at ?? (row.status === 'running' ? new Date().toISOString() : null),
          row.speed
        );

  return {
    id: row.id,
    mode: row.mode as TransferMode,
    status: row.status as JobStatus,
    srcRemote: row.src_remote,
    srcPath: row.src_path,
    dstRemote: row.dst_remote,
    dstPath: row.dst_path,
    items: row.items_json ? (JSON.parse(row.items_json) as TransferItemRef[]) : null,
    options: row.options_json ? (JSON.parse(row.options_json) as TransferOptions) : {},
    rcloneJobId: row.rclone_job_id,
    rcloneGroup: row.rclone_group,
    progress: row.progress,
    speed: row.speed,
    avgSpeed: computedAvg,
    eta: row.eta,
    bytesTransferred: row.bytes_transferred,
    bytesTotal: row.bytes_total,
    transfersDone: row.transfers_done,
    transfersTotal: row.transfers_total,
    currentFiles: row.current_files_json ? JSON.parse(row.current_files_json) : [],
    errorsCount: row.errors_count,
    errorLog: row.error_log,
    scheduleId: row.schedule_id,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

function globToRegex(pattern: string): RegExp {
  const escaped = pattern
    .trim()
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '___DOUBLE_STAR___')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/___DOUBLE_STAR___/g, '.*');
  return new RegExp(`(^|/)${escaped}$`, 'i');
}

function matchesFilters(filePath: string, include?: string[], exclude?: string[]): boolean {
  const cleanInclude = (include ?? []).map((s) => s.trim()).filter(Boolean);
  const cleanExclude = (exclude ?? []).map((s) => s.trim()).filter(Boolean);

  if (cleanInclude.length > 0) {
    const matched = cleanInclude.some((pat) => globToRegex(pat).test(filePath));
    if (!matched) return false;
  }
  if (cleanExclude.length > 0) {
    const excluded = cleanExclude.some((pat) => globToRegex(pat).test(filePath));
    if (excluded) return false;
  }
  return true;
}

function buildRcloneTransferConfig(mode: TransferMode, options: TransferOptions): RcloneTransferConfig {
  const settings = getSettings();
  const transfers = options.transfers ?? settings.defaultTransfers ?? 8;
  const checkers = options.checkers ?? settings.defaultCheckers ?? 16;
  const bufferSizeMb = options.bufferSizeMb ?? settings.defaultBufferSizeMb ?? 64;
  const multiThreadStreams = options.multiThreadStreams ?? settings.defaultMultiThreadStreams ?? 8;
  const fastList = options.fastList ?? settings.defaultFastList ?? true;

  const cfg: RcloneTransferConfig = {
    Transfers: Math.min(64, Math.max(1, transfers)),
    Checkers: Math.min(64, Math.max(1, checkers)),
    BufferSize: Math.min(512, Math.max(4, bufferSizeMb)) * 1024 * 1024,
    MultiThreadStreams: Math.min(32, Math.max(0, multiThreadStreams)),
    MultiThreadCutoff: 64 * 1024 * 1024,
    UseListR: fastList,
  };
  const bw = options.bwlimit !== undefined ? options.bwlimit.trim() : settings.defaultBwlimit.trim();
  if (bw && bw !== '0') {
    cfg.BwLimit = bw;
  }
  const checksum = options.checksum ?? settings.defaultChecksum;
  if (checksum || mode === 'mirror') {
    cfg.Checksum = true;
  }
  if (options.ignoreExisting ?? settings.defaultIgnoreExisting) {
    cfg.IgnoreExisting = true;
  }
  if (mode === 'mirror') {
    cfg.DeleteMode = 2; // delete during transfer for strict mirroring
  }
  return cfg;
}

function buildRcloneFilter(options: TransferOptions): RcloneTransferFilter | undefined {
  const inc = (options.include ?? []).map((s) => s.trim()).filter(Boolean);
  const exc = (options.exclude ?? []).map((s) => s.trim()).filter(Boolean);
  if (inc.length === 0 && exc.length === 0) return undefined;
  return {
    ...(inc.length > 0 ? { IncludeRule: inc } : {}),
    ...(exc.length > 0 ? { ExcludeRule: exc } : {}),
  };
}

class JobManager {
  private listeners = new Set<SseListener>();
  private doneCallbacks = new Set<JobDoneCallback>();
  private activeRunners = new Map<string, { canceled: boolean; group: string }>();
  private pollTimer: NodeJS.Timeout | null = null;
  private isProcessingQueue = false;

  start(): void {
    // Poll running jobs every 1 second for live SSE progress updates
    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => {
        void this.tick();
      }, 1000);
    }
    void this.processQueue();
  }

  stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  subscribe(listener: SseListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onJobDone(cb: JobDoneCallback): () => void {
    this.doneCallbacks.add(cb);
    return () => {
      this.doneCallbacks.delete(cb);
    };
  }

  private emit(event: SseEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Ignore disconnected client
      }
    }
  }

  listJobs(status?: string, limit = 100): TransferJob[] {
    let rows: JobRow[];
    if (status && status !== 'all') {
      rows = db
        .prepare('SELECT * FROM jobs WHERE status = ? ORDER BY created_at DESC LIMIT ?')
        .all(status, limit) as unknown as JobRow[];
    } else {
      rows = db
        .prepare('SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?')
        .all(limit) as unknown as JobRow[];
    }
    return rows.map(rowToJob);
  }

  getJob(id: string): TransferJob | null {
    const row = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as unknown as JobRow | undefined;
    return row ? rowToJob(row) : null;
  }

  createJob(input: {
    mode: TransferMode;
    srcRemote: string;
    srcPath?: string;
    dstRemote: string;
    dstPath?: string;
    items?: TransferItemRef[];
    options?: TransferOptions;
    scheduleId?: string;
  }): TransferJob {
    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const srcRemote = normalizeRemoteName(input.srcRemote);
    const dstRemote = normalizeRemoteName(input.dstRemote);
    const srcPath = normalizePath(input.srcPath ?? '');
    const dstPath = normalizePath(input.dstPath ?? '');
    const group = `job-${id}`;

    if (srcRemote === dstRemote && srcPath === dstPath && (!input.items || input.items.length === 0)) {
      throw new AppError('Origem e destino não podem ser idênticos.', 400, 'SAME_SRC_DST');
    }

    db.prepare(
      `INSERT INTO jobs (
        id, mode, status, src_remote, src_path, dst_remote, dst_path,
        items_json, options_json, rclone_group, created_at, schedule_id
      ) VALUES (?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.mode,
      srcRemote,
      srcPath,
      dstRemote,
      dstPath,
      input.items && input.items.length > 0 ? JSON.stringify(input.items) : null,
      JSON.stringify(input.options ?? {}),
      group,
      nowIso,
      input.scheduleId ?? null
    );

    const job = this.getJob(id)!;
    this.emit({ type: 'job:created', data: job });
    void this.processQueue();
    return job;
  }

  async cancelJob(id: string): Promise<TransferJob> {
    const job = this.getJob(id);
    if (!job) {
      throw new AppError('Tarefa não encontrada.', 404, 'JOB_NOT_FOUND');
    }
    if (job.status === 'completed' || job.status === 'failed' || job.status === 'canceled') {
      return job;
    }

    const runner = this.activeRunners.get(id);
    if (runner) {
      runner.canceled = true;
    }

    if (job.rcloneGroup) {
      try {
        await rclone.stopGroup(job.rcloneGroup);
      } catch {
        // Group may already have stopped
      }
      await rclone.deleteStats(job.rcloneGroup);
    }

    const nowIso = new Date().toISOString();
    const finalAvgSpeed = computeAvgSpeed(job.bytesTransferred, job.startedAt, nowIso, job.avgSpeed || job.speed);
    db.prepare(
      `UPDATE jobs
       SET status = 'canceled', finished_at = ?, speed = 0, avg_speed = ?, eta = NULL, current_files_json = '[]'
       WHERE id = ?`
    ).run(nowIso, finalAvgSpeed, id);

    this.activeRunners.delete(id);
    const updated = this.getJob(id)!;
    this.emit({ type: 'job:canceled', data: updated });
    this.notifyDone(updated);
    void this.processQueue();
    return updated;
  }

  retryJob(id: string): TransferJob {
    const old = this.getJob(id);
    if (!old) {
      throw new AppError('Tarefa não encontrada.', 404, 'JOB_NOT_FOUND');
    }
    return this.createJob({
      mode: old.mode,
      srcRemote: old.srcRemote,
      srcPath: old.srcPath,
      dstRemote: old.dstRemote,
      dstPath: old.dstPath,
      items: old.items ?? undefined,
      options: old.options,
      scheduleId: old.scheduleId ?? undefined,
    });
  }

  deleteJob(id: string): void {
    const job = this.getJob(id);
    if (!job) {
      throw new AppError('Tarefa não encontrada.', 404, 'JOB_NOT_FOUND');
    }
    if (job.status === 'running') {
      throw new AppError('Cancele a tarefa em andamento antes de excluí-la.', 400, 'JOB_RUNNING');
    }
    db.prepare('DELETE FROM jobs WHERE id = ?').run(id);
  }

  clearFinishedJobs(): number {
    const res = db.prepare(`DELETE FROM jobs WHERE status IN ('completed', 'failed', 'canceled')`).run();
    return Number(res.changes);
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessingQueue) return;
    this.isProcessingQueue = true;

    try {
      const settings = getSettings();
      const maxConcurrent = Math.max(1, settings.maxConcurrentJobs || 2);

      while (this.activeRunners.size < maxConcurrent) {
        const nextRow = db
          .prepare(`SELECT * FROM jobs WHERE status = 'queued' ORDER BY created_at ASC LIMIT 1`)
          .get() as unknown as JobRow | undefined;

        if (!nextRow) break;
        const job = rowToJob(nextRow);
        void this.runJob(job);
      }
    } finally {
      this.isProcessingQueue = false;
    }
  }

  private async runJob(job: TransferJob): Promise<void> {
    const group = job.rcloneGroup || `job-${job.id}`;
    const runnerState = { canceled: false, group };
    this.activeRunners.set(job.id, runnerState);

    const startedAt = new Date().toISOString();
    db.prepare(`UPDATE jobs SET status = 'running', started_at = ?, rclone_group = ? WHERE id = ?`).run(
      startedAt,
      group,
      job.id
    );
    this.emit({ type: 'job:update', data: this.getJob(job.id) });

    try {
      const rcConfig = buildRcloneTransferConfig(job.mode, job.options);
      const rcFilter = buildRcloneFilter(job.options);
      const rcOp: 'copy' | 'move' | 'sync' = job.mode === 'mirror' ? 'sync' : job.mode;

      if (job.items && job.items.length > 0) {
        // Execute selected files/folders concurrently (up to Transfers workers) under one rclone stats group
        const concurrency = Math.max(1, Math.min(rcConfig.Transfers ?? 8, job.items.length));
        let cursor = 0;
        const errors: string[] = [];

        const worker = async () => {
          while (!runnerState.canceled) {
            const idx = cursor++;
            if (idx >= job.items!.length) return;
            const item = job.items![idx];
            const cleanItemPath = normalizePath(item.path);
            const targetSubPath = joinPath(job.dstPath, item.name);

            try {
              let rcJobId: number | undefined;
              if (item.isDir) {
                const srcFs = buildFsString(job.srcRemote, cleanItemPath);
                const dstFs = buildFsString(job.dstRemote, targetSubPath);
                const res = await rclone.syncStart(rcOp === 'sync' ? 'copy' : rcOp, srcFs, dstFs, {
                  group,
                  config: rcConfig,
                  filter: rcFilter,
                  deleteEmptySrcDirs: rcOp === 'move',
                  createEmptySrcDirs: true,
                });
                rcJobId = res.jobid;
              } else {
                const res =
                  rcOp === 'move'
                    ? await rclone.moveFile(job.srcRemote, cleanItemPath, job.dstRemote, targetSubPath, {
                        _async: true,
                        _group: group,
                        _config: rcConfig,
                      })
                    : await rclone.copyFile(job.srcRemote, cleanItemPath, job.dstRemote, targetSubPath, {
                        _async: true,
                        _group: group,
                        _config: rcConfig,
                      });
                rcJobId = res.jobid;
              }

              if (rcJobId !== undefined) {
                db.prepare('UPDATE jobs SET rclone_job_id = ? WHERE id = ?').run(rcJobId, job.id);
                await this.waitForRcloneJob(job.id, rcJobId, group, runnerState);
              }
            } catch (itemErr) {
              errors.push(
                `${item.name}: ${sanitizeErrorString(itemErr instanceof Error ? itemErr.message : String(itemErr))}`
              );
            }
          }
        };

        await Promise.all(Array.from({ length: concurrency }, () => worker()));
        if (errors.length > 0 && !runnerState.canceled) {
          throw new Error(errors.join('\n'));
        }
      } else {
        const srcFs = buildFsString(job.srcRemote, job.srcPath);
        const dstFs = buildFsString(job.dstRemote, job.dstPath);
        const res = await rclone.syncStart(rcOp, srcFs, dstFs, {
          group,
          config: rcConfig,
          filter: rcFilter,
          deleteEmptySrcDirs: rcOp === 'move',
          createEmptySrcDirs: true,
        });
        db.prepare('UPDATE jobs SET rclone_job_id = ? WHERE id = ?').run(res.jobid, job.id);
        await this.waitForRcloneJob(job.id, res.jobid, group, runnerState);
      }

      if (runnerState.canceled) {
        return;
      }

      // Final stats pull before completing
      await this.syncStatsForJob(job.id, group);
      const latest = this.getJob(job.id)!;
      const finishedAt = new Date().toISOString();
      const finalAvgSpeed = computeAvgSpeed(
        latest.bytesTransferred,
        latest.startedAt ?? startedAt,
        finishedAt,
        latest.avgSpeed || latest.speed
      );

      if (latest.errorsCount > 0 && latest.errorLog) {
        db.prepare(
          `UPDATE jobs SET status = 'failed', finished_at = ?, speed = 0, avg_speed = ?, eta = NULL, current_files_json = '[]' WHERE id = ?`
        ).run(finishedAt, finalAvgSpeed, job.id);
        const failedJob = this.getJob(job.id)!;
        this.emit({ type: 'job:failed', data: failedJob });
        this.notifyDone(failedJob);
      } else {
        db.prepare(
          `UPDATE jobs SET status = 'completed', progress = 100, finished_at = ?, speed = 0, avg_speed = ?, eta = 0, current_files_json = '[]' WHERE id = ?`
        ).run(finishedAt, finalAvgSpeed, job.id);
        const completedJob = this.getJob(job.id)!;
        this.emit({ type: 'job:completed', data: completedJob });
        this.notifyDone(completedJob);
      }
    } catch (err) {
      if (runnerState.canceled) return;
      const msg = sanitizeErrorString(err instanceof Error ? err.message : String(err));
      const finishedAt = new Date().toISOString();
      const latest = this.getJob(job.id);
      const finalAvgSpeed = computeAvgSpeed(
        latest?.bytesTransferred ?? 0,
        latest?.startedAt ?? startedAt,
        finishedAt,
        latest?.avgSpeed || latest?.speed || 0
      );
      db.prepare(
        `UPDATE jobs
         SET status = 'failed',
             errors_count = CASE WHEN errors_count = 0 THEN 1 ELSE errors_count END,
             error_log = CASE WHEN error_log = '' THEN ? ELSE error_log || '\n' || ? END,
             finished_at = ?,
             speed = 0,
             avg_speed = ?,
             eta = NULL,
             current_files_json = '[]'
         WHERE id = ?`
      ).run(msg, msg, finishedAt, finalAvgSpeed, job.id);
      const failedJob = this.getJob(job.id)!;
      this.emit({ type: 'job:failed', data: failedJob });
      this.notifyDone(failedJob);
    } finally {
      this.activeRunners.delete(job.id);
      await rclone.deleteStats(group);
      void this.processQueue();
    }
  }

  private async waitForRcloneJob(
    localJobId: string,
    rcJobId: number,
    group: string,
    runnerState: { canceled: boolean }
  ): Promise<void> {
    while (!runnerState.canceled) {
      await new Promise((resolve) => setTimeout(resolve, 800));
      if (runnerState.canceled) return;

      await this.syncStatsForJob(localJobId, group);

      const status = await rclone.jobStatus(rcJobId);
      if (status.finished) {
        if (!status.success) {
          throw new Error(status.error || 'Falha na execução da tarefa no rclone.');
        }
        return;
      }
    }
  }

  private async syncStatsForJob(jobId: string, group: string): Promise<void> {
    try {
      const stats = await rclone.coreStats(group);
      const bytesTotal = stats.totalBytes || 0;
      const bytesTransferred = stats.bytes || 0;
      const transfersDone = stats.transfers || 0;
      const transfersTotal = stats.totalTransfers || 0;

      let progress = 0;
      if (bytesTotal > 0) {
        progress = Math.min(99.9, Math.round((bytesTransferred / bytesTotal) * 1000) / 10);
      } else if (transfersTotal > 0) {
        progress = Math.min(99.9, Math.round((transfersDone / transfersTotal) * 1000) / 10);
      }

      const currentFiles = (stats.transferring ?? []).slice(0, 10).map((f) => ({
        name: f.name,
        percentage: f.percentage ?? 0,
        speed: f.speed ?? 0,
        size: f.size ?? 0,
        bytes: f.bytes ?? 0,
      }));

      const lastErr = stats.lastError ? sanitizeErrorString(stats.lastError) : '';
      const existing = this.getJob(jobId);
      const liveAvgSpeed = computeAvgSpeed(
        bytesTransferred,
        existing?.startedAt ?? null,
        new Date().toISOString(),
        stats.speed ?? 0
      );

      db.prepare(
        `UPDATE jobs
         SET progress = ?,
             speed = ?,
             avg_speed = ?,
             eta = ?,
             bytes_transferred = ?,
             bytes_total = ?,
             transfers_done = ?,
             transfers_total = ?,
             current_files_json = ?,
             errors_count = ?,
             error_log = CASE
               WHEN ? != '' AND instr(error_log, ?) = 0 THEN
                 CASE WHEN error_log = '' THEN ? ELSE error_log || '\n' || ? END
               ELSE error_log
             END
         WHERE id = ? AND status = 'running'`
      ).run(
        progress,
        stats.speed ?? 0,
        liveAvgSpeed,
        stats.eta ?? null,
        bytesTransferred,
        bytesTotal,
        transfersDone,
        transfersTotal,
        JSON.stringify(currentFiles),
        stats.errors ?? 0,
        lastErr,
        lastErr,
        lastErr,
        lastErr,
        jobId
      );

      const updated = this.getJob(jobId);
      if (updated) {
        this.emit({ type: 'job:update', data: updated });
      }
    } catch {
      // Transient stats polling error; will retry next tick
    }
  }

  private async tick(): Promise<void> {
    if (this.activeRunners.size === 0) return;
    for (const [jobId, info] of this.activeRunners.entries()) {
      if (!info.canceled) {
        await this.syncStatsForJob(jobId, info.group);
      }
    }
  }

  private notifyDone(job: TransferJob): void {
    for (const cb of this.doneCallbacks) {
      try {
        cb(job);
      } catch {
        // ignore listener failure
      }
    }
  }

  /**
   * Simulates a transfer before execution (Dry-Run), combining a recursive file diff
   * with rclone's native DryRun validation so the user sees exactly what would happen.
   */
  async simulateTransfer(input: {
    mode: TransferMode;
    srcRemote: string;
    srcPath?: string;
    dstRemote: string;
    dstPath?: string;
    options?: TransferOptions;
  }): Promise<DryRunResult> {
    const srcRemote = normalizeRemoteName(input.srcRemote);
    const dstRemote = normalizeRemoteName(input.dstRemote);
    const srcPath = normalizePath(input.srcPath ?? '');
    const dstPath = normalizePath(input.dstPath ?? '');
    const options = input.options ?? {};

    const srcFs = buildFsString(srcRemote, srcPath);
    const dstFs = buildFsString(dstRemote, dstPath);

    const warnings: string[] = [];
    if (input.mode === 'sync' || input.mode === 'mirror') {
      warnings.push(
        'Atenção: o modo selecionado pode excluir arquivos no destino que não existem na origem.'
      );
    }
    if (input.mode === 'move') {
      warnings.push('Atenção: os arquivos transferidos serão removidos da origem após a conclusão.');
    }

    const [srcItems, dstItems, dumpedCfg] = await Promise.all([
      rclone.list(srcRemote, srcPath, { recurse: true, filesOnly: true }),
      rclone.list(dstRemote, dstPath, { recurse: true, filesOnly: true }).catch(() => [] as RcloneListItem[]),
      rclone.dumpConfig().catch(() => ({} as Record<string, Record<string, string>>)),
    ]);

    const involvesDrime =
      dumpedCfg[srcRemote]?.type === 'drime' || dumpedCfg[dstRemote]?.type === 'drime';
    if (involvesDrime) {
      warnings.push(
        'Nota (Drime): o Drime não suporta data de modificação nem hashes/checksum no rclone; a comparação de arquivos é feita pelo tamanho.'
      );
    }

    const srcMap = new Map<string, RcloneListItem>();
    for (const item of srcItems) {
      if (item.IsDir) continue;
      if (!matchesFilters(item.Path, options.include, options.exclude)) continue;
      srcMap.set(item.Path, item);
    }

    const dstMap = new Map<string, RcloneListItem>();
    for (const item of dstItems) {
      if (item.IsDir) continue;
      if (!matchesFilters(item.Path, options.include, options.exclude)) continue;
      dstMap.set(item.Path, item);
    }

    const entries: DryRunEntry[] = [];
    let copyCount = 0;
    let updateCount = 0;
    let deleteCount = 0;
    let skipCount = 0;
    let totalTransferBytes = 0;
    let totalDeleteBytes = 0;

    for (const [relPath, srcFile] of srcMap.entries()) {
      const dstFile = dstMap.get(relPath);
      const size = Math.max(0, srcFile.Size || 0);

      if (!dstFile) {
        copyCount++;
        totalTransferBytes += size;
        entries.push({
          path: relPath,
          size,
          action: input.mode === 'move' ? 'move' : 'copy',
          reason: 'Novo arquivo no destino',
        });
      } else if (options.ignoreExisting) {
        skipCount++;
        entries.push({
          path: relPath,
          size,
          action: 'skip',
          reason: 'Já existe (ignorar existentes ativado)',
        });
      } else {
        const srcTime = Date.parse(srcFile.ModTime || '') || 0;
        const dstTime = Date.parse(dstFile.ModTime || '') || 0;
        const sizeDiffers = srcFile.Size !== dstFile.Size;
        const timeDiffers = !involvesDrime && Math.abs(srcTime - dstTime) > 1500;
        const forceChecksum = !involvesDrime && (Boolean(options.checksum) || input.mode === 'mirror');

        if (sizeDiffers || timeDiffers || forceChecksum) {
          updateCount++;
          totalTransferBytes += size;
          entries.push({
            path: relPath,
            size,
            action: 'update',
            reason: sizeDiffers
              ? 'Tamanho diferente'
              : timeDiffers
                ? 'Data de modificação diferente'
                : 'Verificação por checksum',
          });
        } else {
          skipCount++;
          entries.push({
            path: relPath,
            size,
            action: 'skip',
            reason: involvesDrime ? 'Mesmo tamanho (Drime)' : 'Arquivo já idêntico',
          });
        }
      }
    }

    if (input.mode === 'sync' || input.mode === 'mirror') {
      for (const [relPath, dstFile] of dstMap.entries()) {
        if (!srcMap.has(relPath)) {
          const size = Math.max(0, dstFile.Size || 0);
          deleteCount++;
          totalDeleteBytes += size;
          entries.push({
            path: relPath,
            size,
            action: 'delete',
            reason: 'Não existe na origem (será removido do destino)',
          });
        }
      }
    }

    // Also run rclone's native DryRun to confirm credentials, filters, and syntax
    let rcloneValidated = false;
    try {
      const rcOp: 'copy' | 'move' | 'sync' = input.mode === 'mirror' ? 'sync' : input.mode;
      const rcConfig: RcloneTransferConfig = {
        ...buildRcloneTransferConfig(input.mode, options),
        DryRun: true,
      };
      const rcFilter = buildRcloneFilter(options);
      const group = `dryrun-${crypto.randomUUID()}`;
      const started = await rclone.syncStart(rcOp, srcFs, dstFs, {
        group,
        config: rcConfig,
        filter: rcFilter,
      });

      // Wait briefly for dry-run job completion (up to 15s)
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        const st = await rclone.jobStatus(started.jobid);
        if (st.finished) {
          rcloneValidated = st.success;
          if (!st.success && st.error) {
            warnings.push(`Validação rclone: ${sanitizeErrorString(st.error)}`);
          }
          break;
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      await rclone.deleteStats(group);
    } catch (err) {
      warnings.push(
        `Aviso na validação dry-run do rclone: ${sanitizeErrorString(err instanceof Error ? err.message : String(err))}`
      );
    }

    const MAX_ENTRIES = 500;
    const truncated = entries.length > MAX_ENTRIES;

    return {
      mode: input.mode,
      srcFs,
      dstFs,
      summary: {
        copyCount,
        updateCount,
        deleteCount,
        skipCount,
        totalTransferBytes,
        totalDeleteBytes,
      },
      entries: truncated ? entries.slice(0, MAX_ENTRIES) : entries,
      truncated,
      rcloneValidated,
      warnings,
    };
  }
}

export const jobManager = new JobManager();
