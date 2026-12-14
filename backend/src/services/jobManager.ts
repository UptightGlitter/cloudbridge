import crypto from 'node:crypto';
import { db, getSettings } from '../db/database.js';
import {
  rclone,
  buildFsString,
  escapeRcloneGlob,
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
export type SpeedProfileId = 'auto' | 'safe' | 'balanced' | 'turbo' | 'custom';

export interface TransferItemRef {
  path: string;
  name: string;
  isDir: boolean;
}

export interface TransferOptions {
  profile?: SpeedProfileId;
  transfers?: number;
  checkers?: number;
  bufferSizeMb?: number;
  multiThreadStreams?: number;
  orderBy?: string;
  retries?: number;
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

/**
 * Per-backend optimal concurrency & buffer profile.
 * Avoids 429 rate-limit throttling on strict APIs (MEGA, Google Drive, OneDrive, Drime)
 * while saturating bandwidth on wide backends (Drime R2 multipart, pCloud, S3/B2, Local).
 */
interface BackendSpeedCap {
  transfers: number;
  checkers: number;
  bufferSizeMb: number;
  supportsFastList: boolean;
}

const BACKEND_SPEED_CAPS: Record<string, BackendSpeedCap> = {
  drime: { transfers: 8, checkers: 8, bufferSizeMb: 64, supportsFastList: false },
  onedrive: { transfers: 6, checkers: 8, bufferSizeMb: 64, supportsFastList: false },
  pcloud: { transfers: 8, checkers: 12, bufferSizeMb: 64, supportsFastList: true },
  mega: { transfers: 4, checkers: 4, bufferSizeMb: 32, supportsFastList: true },
  drive: { transfers: 4, checkers: 8, bufferSizeMb: 64, supportsFastList: true },
  dropbox: { transfers: 6, checkers: 8, bufferSizeMb: 64, supportsFastList: true },
  box: { transfers: 6, checkers: 8, bufferSizeMb: 64, supportsFastList: false },
  s3: { transfers: 12, checkers: 16, bufferSizeMb: 64, supportsFastList: true },
  b2: { transfers: 12, checkers: 16, bufferSizeMb: 64, supportsFastList: true },
  sftp: { transfers: 8, checkers: 8, bufferSizeMb: 32, supportsFastList: false },
  ftp: { transfers: 4, checkers: 4, bufferSizeMb: 32, supportsFastList: false },
  webdav: { transfers: 6, checkers: 8, bufferSizeMb: 32, supportsFastList: false },
  local: { transfers: 12, checkers: 16, bufferSizeMb: 64, supportsFastList: true },
  alias: { transfers: 12, checkers: 16, bufferSizeMb: 64, supportsFastList: true },
};

const DEFAULT_BACKEND_CAP: BackendSpeedCap = {
  transfers: 8,
  checkers: 8,
  bufferSizeMb: 64,
  supportsFastList: true,
};

function getBackendCap(rcloneType?: string): BackendSpeedCap {
  if (!rcloneType) return DEFAULT_BACKEND_CAP;
  return BACKEND_SPEED_CAPS[rcloneType.toLowerCase()] ?? DEFAULT_BACKEND_CAP;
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

const NS_PER_SECOND = 1_000_000_000;

export function buildRcloneTransferConfig(
  mode: TransferMode,
  options: TransferOptions,
  remoteTypes?: { srcType?: string; dstType?: string }
): RcloneTransferConfig {
  const settings = getSettings();
  const useAutoProfile =
    options.profile === 'auto' ||
    (options.profile === undefined &&
      options.transfers === undefined &&
      options.checkers === undefined);

  let transfers: number;
  let checkers: number;
  let bufferSizeMb: number;
  let multiThreadStreams: number;
  let fastList: boolean;

  if (useAutoProfile && (remoteTypes?.srcType || remoteTypes?.dstType)) {
    const srcCap = getBackendCap(remoteTypes.srcType);
    const dstCap = getBackendCap(remoteTypes.dstType);
    transfers = Math.min(srcCap.transfers, dstCap.transfers);
    checkers = Math.min(srcCap.checkers, dstCap.checkers);
    bufferSizeMb = Math.min(srcCap.bufferSizeMb, dstCap.bufferSizeMb);
    // Multi-thread HTTP Range streams accelerate downloads to random-access local storage,
    // whereas cloud upload targets perform their own chunked multipart concurrency (0 avoids 429 storms).
    const dstIsLocal = remoteTypes.dstType === 'local' || remoteTypes.dstType === 'alias';
    multiThreadStreams = options.multiThreadStreams ?? (dstIsLocal ? 8 : 0);
    // Note: OneDrive without delta=true degrades on ListR; disable ListR when either side lacks efficient ListR
    fastList =
      options.fastList !== undefined
        ? options.fastList
        : srcCap.supportsFastList && dstCap.supportsFastList;
  } else {
    transfers = options.transfers ?? settings.defaultTransfers ?? 8;
    checkers = options.checkers ?? settings.defaultCheckers ?? 8;
    bufferSizeMb = options.bufferSizeMb ?? settings.defaultBufferSizeMb ?? 64;
    multiThreadStreams =
      options.multiThreadStreams !== undefined
        ? options.multiThreadStreams
        : (settings.defaultMultiThreadStreams ?? 0);
    fastList = options.fastList ?? settings.defaultFastList ?? true;
  }

  const orderBy = (options.orderBy ?? settings.defaultOrderBy ?? 'size,mixed,50').trim();

  const cfg: RcloneTransferConfig = {
    Transfers: Math.min(64, Math.max(1, transfers)),
    Checkers: Math.min(64, Math.max(1, checkers)),
    BufferSize: Math.min(512, Math.max(4, bufferSizeMb)) * 1024 * 1024,
    MultiThreadStreams: Math.min(32, Math.max(0, multiThreadStreams)),
    MultiThreadCutoff: 64 * 1024 * 1024,
    Timeout: 5 * 60 * NS_PER_SECOND, // --timeout 5m
    ConnectTimeout: 60 * NS_PER_SECOND, // --contimeout 60s
    LowLevelRetries: 10,
    UseListR: fastList,
  };
  if (orderBy) {
    cfg.OrderBy = orderBy; // --order-by size,mixed,50
  }

  const bw = options.bwlimit !== undefined ? options.bwlimit.trim() : settings.defaultBwlimit.trim();
  if (bw && bw !== '0') {
    cfg.BwLimit = bw;
  }
  const checksum = options.checksum ?? settings.defaultChecksum;
  const involvesDrime = remoteTypes?.srcType === 'drime' || remoteTypes?.dstType === 'drime';
  if ((checksum || mode === 'mirror') && !involvesDrime) {
    cfg.CheckSum = true;
  }
  if (options.ignoreExisting ?? settings.defaultIgnoreExisting) {
    cfg.IgnoreExisting = true;
  }
  if (mode === 'mirror') {
    cfg.DeleteMode = 2; // delete during transfer for strict mirroring
  }
  return cfg;
}

function buildRcloneFilter(
  options: TransferOptions,
  extraIncludeRules?: string[]
): RcloneTransferFilter | undefined {
  const inc = [
    ...(extraIncludeRules ?? []),
    ...(options.include ?? []).map((s) => s.trim()).filter(Boolean),
  ];
  const exc = (options.exclude ?? []).map((s) => s.trim()).filter(Boolean);
  if (inc.length === 0 && exc.length === 0) return undefined;
  return {
    ...(inc.length > 0 ? { IncludeRule: inc } : {}),
    ...(exc.length > 0 ? { ExcludeRule: exc } : {}),
  };
}

function isPermanentError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('unauthorized') ||
    lower.includes('invalid_grant') ||
    lower.includes('token expired') ||
    lower.includes("didn't find section") ||
    lower.includes('directory not found') ||
    lower.includes('insufficient storage') ||
    lower.includes('quota')
  );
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
    const finalAvgSpeed = computeAvgSpeed(
      job.bytesTransferred,
      job.startedAt,
      nowIso,
      job.avgSpeed || job.speed
    );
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
    const res = db
      .prepare(`DELETE FROM jobs WHERE status IN ('completed', 'failed', 'canceled')`)
      .run();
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

  private async runSyncPassWithRetries(
    jobId: string,
    group: string,
    runnerState: { canceled: boolean },
    maxRetries: number,
    startFn: () => Promise<{ jobid?: number }>
  ): Promise<void> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      if (runnerState.canceled) return;
      try {
        const res = await startFn();
        if (res.jobid !== undefined) {
          db.prepare('UPDATE jobs SET rclone_job_id = ? WHERE id = ?').run(res.jobid, jobId);
          await this.waitForRcloneJob(jobId, res.jobid, group, runnerState);
        }
        const stats = await rclone.coreStats(group).catch(() => null);
        if (stats && stats.errors > 0 && stats.retryError && attempt < maxRetries) {
          throw new Error(stats.lastError || 'Erro transitório reportado pelo rclone.');
        }
        return;
      } catch (err) {
        lastError = err;
        if (runnerState.canceled) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (attempt >= maxRetries || isPermanentError(msg)) {
          throw err;
        }
        // Reset transient error counters in DB before next retry pass
        db.prepare(`UPDATE jobs SET errors_count = 0, error_log = '' WHERE id = ?`).run(jobId);
        const delayMs = Math.min(8_000, 1_500 * attempt);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
    if (lastError) throw lastError;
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
      const dumped = await rclone
        .dumpConfig()
        .catch(() => ({} as Record<string, Record<string, string>>));
      const srcType = dumped[job.srcRemote]?.type;
      const dstType = dumped[job.dstRemote]?.type;

      const rcConfig = buildRcloneTransferConfig(job.mode, job.options, { srcType, dstType });
      const rcOp: 'copy' | 'move' | 'sync' = job.mode === 'mirror' ? 'sync' : job.mode;
      const maxRetries = Math.min(20, Math.max(1, job.options.retries ?? 8)); // --retries 8

      if (job.items && job.items.length > 0) {
        const singleOp: 'copy' | 'move' = rcOp === 'sync' ? 'copy' : rcOp;
        const hasCustomInclude = (job.options.include ?? []).some((s) => s.trim().length > 0);
        const allDirectChildren =
          !hasCustomInclude &&
          job.items.every(
            (item) => normalizePath(item.path) === joinPath(job.srcPath, item.name)
          );

        if (job.items.length === 1 && job.items[0].isDir) {
          // Single selected folder -> run 1 direct native sync job on that folder
          const onlyDir = job.items[0];
          const srcFs = buildFsString(job.srcRemote, normalizePath(onlyDir.path));
          const dstFs = buildFsString(job.dstRemote, joinPath(job.dstPath, onlyDir.name));
          const rcFilter = buildRcloneFilter(job.options);

          await this.runSyncPassWithRetries(job.id, group, runnerState, maxRetries, () =>
            rclone.syncStart(singleOp, srcFs, dstFs, {
              group,
              config: rcConfig,
              filter: rcFilter,
              deleteEmptySrcDirs: singleOp === 'move',
              createEmptySrcDirs: true,
            })
          );
          if (singleOp === 'move' && !runnerState.canceled) {
            await rclone.purgeDir(job.srcRemote, normalizePath(onlyDir.path)).catch(() => undefined);
          }
        } else if (allDirectChildren) {
          // Multi-selected files & folders in the same folder -> batch into ONE native sync job
          // so rclone's own --transfers, --checkers, and --order-by=size,mixed,50 pipeline saturates bandwidth!
          const includeRules = job.items.map((item) => {
            const escapedName = escapeRcloneGlob(normalizePath(item.name));
            return item.isDir ? `/${escapedName}/**` : `/${escapedName}`;
          });
          const batchedFilter = buildRcloneFilter(job.options, includeRules);
          const srcFs = buildFsString(job.srcRemote, job.srcPath);
          const dstFs = buildFsString(job.dstRemote, job.dstPath);

          await this.runSyncPassWithRetries(job.id, group, runnerState, maxRetries, () =>
            rclone.syncStart(singleOp, srcFs, dstFs, {
              group,
              config: rcConfig,
              filter: batchedFilter,
              deleteEmptySrcDirs: singleOp === 'move',
              createEmptySrcDirs: true,
            })
          );
        } else {
          // Fallback for items selected across mixed subfolder depths (e.g. recursive search results)
          const rcFilter = buildRcloneFilter(job.options);
          const dirItems = job.items.filter((i) => i.isDir);
          const fileItems = job.items.filter((i) => !i.isDir);
          const errors: string[] = [];

          // Run directory syncs one at a time so Transfers/Checkers aren't multiplied
          for (const dirItem of dirItems) {
            if (runnerState.canceled) break;
            const cleanItemPath = normalizePath(dirItem.path);
            const targetSubPath = joinPath(job.dstPath, dirItem.name);
            try {
              const srcFs = buildFsString(job.srcRemote, cleanItemPath);
              const dstFs = buildFsString(job.dstRemote, targetSubPath);
              await this.runSyncPassWithRetries(job.id, group, runnerState, maxRetries, () =>
                rclone.syncStart(singleOp, srcFs, dstFs, {
                  group,
                  config: rcConfig,
                  filter: rcFilter,
                  deleteEmptySrcDirs: singleOp === 'move',
                  createEmptySrcDirs: true,
                })
              );
            } catch (itemErr) {
              errors.push(
                `${dirItem.name}: ${sanitizeErrorString(itemErr instanceof Error ? itemErr.message : String(itemErr))}`
              );
            }
          }

          if (fileItems.length > 0 && !runnerState.canceled) {
            const concurrency = Math.max(1, Math.min(rcConfig.Transfers ?? 8, fileItems.length));
            let cursor = 0;
            const worker = async () => {
              while (!runnerState.canceled) {
                const idx = cursor++;
                if (idx >= fileItems.length) return;
                const item = fileItems[idx];
                const cleanItemPath = normalizePath(item.path);
                const targetSubPath = joinPath(job.dstPath, item.name);
                try {
                  await this.runSyncPassWithRetries(job.id, group, runnerState, maxRetries, () =>
                    singleOp === 'move'
                      ? rclone.moveFile(job.srcRemote, cleanItemPath, job.dstRemote, targetSubPath, {
                          _async: true,
                          _group: group,
                          _config: rcConfig,
                        })
                      : rclone.copyFile(job.srcRemote, cleanItemPath, job.dstRemote, targetSubPath, {
                          _async: true,
                          _group: group,
                          _config: rcConfig,
                        })
                  );
                } catch (itemErr) {
                  errors.push(
                    `${item.name}: ${sanitizeErrorString(itemErr instanceof Error ? itemErr.message : String(itemErr))}`
                  );
                }
              }
            };
            await Promise.all(Array.from({ length: concurrency }, () => worker()));
          }

          if (errors.length > 0 && !runnerState.canceled) {
            throw new Error(errors.join('\n'));
          }
        }
      } else {
        const srcFs = buildFsString(job.srcRemote, job.srcPath);
        const dstFs = buildFsString(job.dstRemote, job.dstPath);
        const rcFilter = buildRcloneFilter(job.options);

        await this.runSyncPassWithRetries(job.id, group, runnerState, maxRetries, () =>
          rclone.syncStart(rcOp, srcFs, dstFs, {
            group,
            config: rcConfig,
            filter: rcFilter,
            deleteEmptySrcDirs: rcOp === 'move',
            createEmptySrcDirs: true,
          })
        );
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
    let ticks = 0;
    while (!runnerState.canceled) {
      const waitMs = ticks < 6 ? 250 : 650;
      ticks++;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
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

    const srcType = dumpedCfg[srcRemote]?.type;
    const dstType = dumpedCfg[dstRemote]?.type;
    const involvesDrime = srcType === 'drime' || dstType === 'drime';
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
        ...buildRcloneTransferConfig(input.mode, options, { srcType, dstType }),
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
