import crypto from 'node:crypto';
import { Cron } from 'croner';
import { db } from '../db/database.js';
import { config } from '../config.js';
import { jobManager, type TransferJob, type TransferMode, type TransferOptions } from './jobManager.js';
import { normalizePath, normalizeRemoteName } from './rcloneClient.js';
import { AppError } from '../utils/errors.js';

export type FrequencyType = 'daily' | 'weekly' | 'custom';

export interface Schedule {
  id: string;
  name: string;
  enabled: boolean;
  cronExpression: string;
  timezone: string;
  frequencyType: FrequencyType;
  frequencyConfig: Record<string, unknown>;
  mode: TransferMode;
  srcRemote: string;
  srcPath: string;
  dstRemote: string;
  dstPath: string;
  options: TransferOptions;
  lastRunAt: string | null;
  lastStatus: string | null;
  nextRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleRun {
  id: string;
  scheduleId: string;
  jobId: string | null;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  summary: string | null;
  errorMessage: string | null;
}

interface ScheduleRow {
  id: string;
  name: string;
  enabled: number;
  cron_expression: string;
  timezone: string;
  frequency_type: string;
  frequency_config_json: string;
  mode: string;
  src_remote: string;
  src_path: string;
  dst_remote: string;
  dst_path: string;
  options_json: string;
  last_run_at: string | null;
  last_status: string | null;
  next_run_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ScheduleRunRow {
  id: string;
  schedule_id: string;
  job_id: string | null;
  status: string;
  started_at: string;
  finished_at: string | null;
  summary: string | null;
  error_message: string | null;
}

function rowToSchedule(row: ScheduleRow): Schedule {
  return {
    id: row.id,
    name: row.name,
    enabled: Boolean(row.enabled),
    cronExpression: row.cron_expression,
    timezone: row.timezone,
    frequencyType: (row.frequency_type as FrequencyType) || 'custom',
    frequencyConfig: row.frequency_config_json ? JSON.parse(row.frequency_config_json) : {},
    mode: row.mode as TransferMode,
    srcRemote: row.src_remote,
    srcPath: row.src_path,
    dstRemote: row.dst_remote,
    dstPath: row.dst_path,
    options: row.options_json ? (JSON.parse(row.options_json) as TransferOptions) : {},
    lastRunAt: row.last_run_at,
    lastStatus: row.last_status,
    nextRunAt: row.next_run_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToRun(row: ScheduleRunRow): ScheduleRun {
  return {
    id: row.id,
    scheduleId: row.schedule_id,
    jobId: row.job_id,
    status: row.status,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    summary: row.summary,
    errorMessage: row.error_message,
  };
}

export function previewCron(cronExpression: string, timezone = config.timezone, count = 5): string[] {
  try {
    const job = new Cron(cronExpression.trim(), { timezone, paused: true });
    const dates = job.nextRuns(count);
    job.stop();
    return dates.map((d) => d.toISOString());
  } catch (err) {
    throw new AppError(
      `Expressão cron inválida: ${err instanceof Error ? err.message : String(err)}`,
      400,
      'INVALID_CRON'
    );
  }
}

class SchedulerService {
  private timers = new Map<string, Cron>();
  private unsubscribeJobDone: (() => void) | null = null;

  start(): void {
    this.unsubscribeJobDone = jobManager.onJobDone((job) => {
      this.handleJobCompletion(job);
    });
    const all = this.listSchedules();
    for (const schedule of all) {
      if (schedule.enabled) {
        this.registerCron(schedule);
      }
    }
  }

  stop(): void {
    for (const cron of this.timers.values()) {
      cron.stop();
    }
    this.timers.clear();
    if (this.unsubscribeJobDone) {
      this.unsubscribeJobDone();
      this.unsubscribeJobDone = null;
    }
  }

  private registerCron(schedule: Schedule): void {
    this.unregisterCron(schedule.id);
    if (!schedule.enabled) return;

    try {
      const cron = new Cron(
        schedule.cronExpression,
        {
          timezone: schedule.timezone || config.timezone,
          protect: true,
        },
        () => {
          this.triggerSchedule(schedule.id);
        }
      );

      this.timers.set(schedule.id, cron);
      const nextDate = cron.nextRun();
      db.prepare('UPDATE schedules SET next_run_at = ? WHERE id = ?').run(
        nextDate ? nextDate.toISOString() : null,
        schedule.id
      );
    } catch {
      // Invalid cron saved in DB should not crash server startup
    }
  }

  private unregisterCron(scheduleId: string): void {
    const existing = this.timers.get(scheduleId);
    if (existing) {
      existing.stop();
      this.timers.delete(scheduleId);
    }
  }

  listSchedules(): Schedule[] {
    const rows = db.prepare('SELECT * FROM schedules ORDER BY created_at DESC').all() as unknown as ScheduleRow[];
    return rows.map((row) => {
      const sched = rowToSchedule(row);
      const activeCron = this.timers.get(sched.id);
      if (activeCron && sched.enabled) {
        const next = activeCron.nextRun();
        sched.nextRunAt = next ? next.toISOString() : sched.nextRunAt;
      } else if (!sched.enabled) {
        sched.nextRunAt = null;
      }
      return sched;
    });
  }

  getSchedule(id: string): Schedule | null {
    const row = db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as unknown as ScheduleRow | undefined;
    return row ? rowToSchedule(row) : null;
  }

  listRuns(scheduleId: string, limit = 50): ScheduleRun[] {
    const rows = db
      .prepare('SELECT * FROM schedule_runs WHERE schedule_id = ? ORDER BY started_at DESC LIMIT ?')
      .all(scheduleId, limit) as unknown as ScheduleRunRow[];
    return rows.map(rowToRun);
  }

  createSchedule(input: {
    name: string;
    enabled?: boolean;
    cronExpression: string;
    timezone?: string;
    frequencyType?: FrequencyType;
    frequencyConfig?: Record<string, unknown>;
    mode: TransferMode;
    srcRemote: string;
    srcPath?: string;
    dstRemote: string;
    dstPath?: string;
    options?: TransferOptions;
  }): Schedule {
    const timezone = input.timezone || config.timezone;
    const nextRuns = previewCron(input.cronExpression, timezone, 1);

    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const enabled = input.enabled ?? true;

    db.prepare(
      `INSERT INTO schedules (
        id, name, enabled, cron_expression, timezone, frequency_type, frequency_config_json,
        mode, src_remote, src_path, dst_remote, dst_path, options_json,
        next_run_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.name.trim(),
      enabled ? 1 : 0,
      input.cronExpression.trim(),
      timezone,
      input.frequencyType ?? 'custom',
      JSON.stringify(input.frequencyConfig ?? {}),
      input.mode,
      normalizeRemoteName(input.srcRemote),
      normalizePath(input.srcPath ?? ''),
      normalizeRemoteName(input.dstRemote),
      normalizePath(input.dstPath ?? ''),
      JSON.stringify(input.options ?? {}),
      enabled && nextRuns[0] ? nextRuns[0] : null,
      nowIso,
      nowIso
    );

    const schedule = this.getSchedule(id)!;
    if (schedule.enabled) {
      this.registerCron(schedule);
    }
    return this.getSchedule(id)!;
  }

  updateSchedule(
    id: string,
    input: Partial<{
      name: string;
      enabled: boolean;
      cronExpression: string;
      timezone: string;
      frequencyType: FrequencyType;
      frequencyConfig: Record<string, unknown>;
      mode: TransferMode;
      srcRemote: string;
      srcPath: string;
      dstRemote: string;
      dstPath: string;
      options: TransferOptions;
    }>
  ): Schedule {
    const existing = this.getSchedule(id);
    if (!existing) {
      throw new AppError('Agendamento não encontrado.', 404, 'SCHEDULE_NOT_FOUND');
    }

    const nextCron = input.cronExpression?.trim() ?? existing.cronExpression;
    const nextTz = input.timezone ?? existing.timezone;
    const nextEnabled = input.enabled ?? existing.enabled;

    const preview = previewCron(nextCron, nextTz, 1);

    db.prepare(
      `UPDATE schedules
       SET name = ?,
           enabled = ?,
           cron_expression = ?,
           timezone = ?,
           frequency_type = ?,
           frequency_config_json = ?,
           mode = ?,
           src_remote = ?,
           src_path = ?,
           dst_remote = ?,
           dst_path = ?,
           options_json = ?,
           next_run_at = ?,
           updated_at = ?
       WHERE id = ?`
    ).run(
      input.name?.trim() ?? existing.name,
      nextEnabled ? 1 : 0,
      nextCron,
      nextTz,
      input.frequencyType ?? existing.frequencyType,
      JSON.stringify(input.frequencyConfig ?? existing.frequencyConfig),
      input.mode ?? existing.mode,
      input.srcRemote ? normalizeRemoteName(input.srcRemote) : existing.srcRemote,
      input.srcPath !== undefined ? normalizePath(input.srcPath) : existing.srcPath,
      input.dstRemote ? normalizeRemoteName(input.dstRemote) : existing.dstRemote,
      input.dstPath !== undefined ? normalizePath(input.dstPath) : existing.dstPath,
      JSON.stringify(input.options ?? existing.options),
      nextEnabled && preview[0] ? preview[0] : null,
      new Date().toISOString(),
      id
    );

    const updated = this.getSchedule(id)!;
    if (updated.enabled) {
      this.registerCron(updated);
    } else {
      this.unregisterCron(id);
    }
    return this.getSchedule(id)!;
  }

  deleteSchedule(id: string): void {
    const existing = this.getSchedule(id);
    if (!existing) {
      throw new AppError('Agendamento não encontrado.', 404, 'SCHEDULE_NOT_FOUND');
    }
    this.unregisterCron(id);
    db.prepare('DELETE FROM schedules WHERE id = ?').run(id);
  }

  triggerSchedule(id: string): TransferJob {
    const schedule = this.getSchedule(id);
    if (!schedule) {
      throw new AppError('Agendamento não encontrado.', 404, 'SCHEDULE_NOT_FOUND');
    }

    const nowIso = new Date().toISOString();
    const runId = crypto.randomUUID();

    const job = jobManager.createJob({
      mode: schedule.mode,
      srcRemote: schedule.srcRemote,
      srcPath: schedule.srcPath,
      dstRemote: schedule.dstRemote,
      dstPath: schedule.dstPath,
      options: schedule.options,
      scheduleId: schedule.id,
    });

    db.prepare(
      `INSERT INTO schedule_runs (id, schedule_id, job_id, status, started_at)
       VALUES (?, ?, ?, 'running', ?)`
    ).run(runId, schedule.id, job.id, nowIso);

    const activeCron = this.timers.get(schedule.id);
    const nextRun = activeCron?.nextRun()?.toISOString() ?? schedule.nextRunAt;

    db.prepare(
      `UPDATE schedules SET last_run_at = ?, last_status = 'running', next_run_at = ? WHERE id = ?`
    ).run(nowIso, nextRun, schedule.id);

    return job;
  }

  private handleJobCompletion(job: TransferJob): void {
    if (!job.scheduleId) return;
    const finishedAt = job.finishedAt ?? new Date().toISOString();
    const summary = `${job.transfersDone} arquivo(s) transferido(s)`;
    const errMsg = job.errorLog || null;

    db.prepare(
      `UPDATE schedule_runs
       SET status = ?, finished_at = ?, summary = ?, error_message = ?
       WHERE job_id = ?`
    ).run(job.status, finishedAt, summary, errMsg, job.id);

    db.prepare(`UPDATE schedules SET last_status = ? WHERE id = ?`).run(job.status, job.scheduleId);
  }
}

export const schedulerService = new SchedulerService();
