import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import { hashPassword } from '../utils/crypto.js';

const dbPath = path.join(config.dataDir, 'cloudbridge.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

export function getInternalFlag(key: string): boolean {
  const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key) as
    | { value_json: string }
    | undefined;
  return row?.value_json === 'true';
}

export function setInternalFlag(key: string, value: boolean): void {
  db.prepare(
    `INSERT INTO settings (key, value_json, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`
  ).run(key, JSON.stringify(value));
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS login_attempts (
      key TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL,
      status TEXT NOT NULL,
      src_remote TEXT NOT NULL,
      src_path TEXT NOT NULL DEFAULT '',
      dst_remote TEXT NOT NULL,
      dst_path TEXT NOT NULL DEFAULT '',
      items_json TEXT,
      options_json TEXT NOT NULL DEFAULT '{}',
      rclone_job_id INTEGER,
      rclone_group TEXT,
      progress REAL NOT NULL DEFAULT 0,
      speed REAL NOT NULL DEFAULT 0,
      avg_speed REAL NOT NULL DEFAULT 0,
      eta INTEGER,
      bytes_transferred INTEGER NOT NULL DEFAULT 0,
      bytes_total INTEGER NOT NULL DEFAULT 0,
      transfers_done INTEGER NOT NULL DEFAULT 0,
      transfers_total INTEGER NOT NULL DEFAULT 0,
      current_files_json TEXT NOT NULL DEFAULT '[]',
      errors_count INTEGER NOT NULL DEFAULT 0,
      error_log TEXT NOT NULL DEFAULT '',
      schedule_id TEXT,
      created_at TEXT NOT NULL,
      started_at TEXT,
      finished_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
    CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs(created_at DESC);

    CREATE TABLE IF NOT EXISTS schedules (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      cron_expression TEXT NOT NULL,
      timezone TEXT NOT NULL,
      frequency_type TEXT NOT NULL DEFAULT 'custom',
      frequency_config_json TEXT NOT NULL DEFAULT '{}',
      mode TEXT NOT NULL,
      src_remote TEXT NOT NULL,
      src_path TEXT NOT NULL DEFAULT '',
      dst_remote TEXT NOT NULL,
      dst_path TEXT NOT NULL DEFAULT '',
      options_json TEXT NOT NULL DEFAULT '{}',
      last_run_at TEXT,
      last_status TEXT,
      next_run_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS schedule_runs (
      id TEXT PRIMARY KEY,
      schedule_id TEXT NOT NULL,
      job_id TEXT,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      summary TEXT,
      error_message TEXT,
      FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_schedule_runs_schedule_id ON schedule_runs(schedule_id, started_at DESC);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Safe schema migrations for existing databases
  const jobCols = db.prepare(`PRAGMA table_info(jobs)`).all() as Array<{ name: string }>;
  if (!jobCols.some((c) => c.name === 'avg_speed')) {
    db.exec(`ALTER TABLE jobs ADD COLUMN avg_speed REAL NOT NULL DEFAULT 0`);
  }

  // Seed default admin user if no users exist yet
  const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  if (userCount.count === 0) {
    const hash = hashPassword(config.adminPassword);
    db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(config.adminUser, hash);
  }

  // Seed default app settings tuned for high-throughput cloud uploads & transfers
  const defaultSettings: Record<string, unknown> = {
    theme: 'dark',
    language: 'pt-BR',
    defaultTransfers: 8,
    defaultCheckers: 8,
    defaultBufferSizeMb: 64,
    defaultMultiThreadStreams: 0,
    defaultOrderBy: 'size,mixed,50',
    defaultFastList: true,
    defaultBwlimit: '',
    defaultChecksum: false,
    defaultIgnoreExisting: false,
    maxConcurrentJobs: config.maxConcurrentJobs,
    disablePasswordLogin: false,
  };

  const insertSetting = db.prepare(
    `INSERT OR IGNORE INTO settings (key, value_json, updated_at) VALUES (?, ?, datetime('now'))`
  );
  for (const [key, value] of Object.entries(defaultSettings)) {
    insertSetting.run(key, JSON.stringify(value));
  }

  // One-time migration from legacy defaults (checkers=16, multiThreadStreams=8) to optimal cloud upload defaults
  if (!getInternalFlag('_migration_speed_defaults_v2')) {
    const curr = getSettings();
    const patch: Partial<AppSettings> = {
      defaultOrderBy: curr.defaultOrderBy || 'size,mixed,50',
    };
    if (curr.defaultMultiThreadStreams === 8) {
      patch.defaultMultiThreadStreams = 0;
    }
    if (curr.defaultCheckers === 16) {
      patch.defaultCheckers = 8;
    }
    updateSettings(patch);
    setInternalFlag('_migration_speed_defaults_v2', true);
  }

  // Mark any jobs left in "running" state from a previous crash/restart as failed
  db.prepare(
    `UPDATE jobs
     SET status = 'failed',
         error_log = CASE
           WHEN error_log = '' THEN 'Interrompida devido à reinicialização do servidor.'
           ELSE error_log || '\nInterrompida devido à reinicialização do servidor.'
         END,
         finished_at = datetime('now')
     WHERE status = 'running'`
  ).run();
}

export interface AppSettings {
  theme: 'light' | 'dark' | 'system';
  language: 'pt-BR' | 'en-US';
  defaultTransfers: number;
  defaultCheckers: number;
  defaultBufferSizeMb: number;
  defaultMultiThreadStreams: number;
  defaultOrderBy: string;
  defaultFastList: boolean;
  defaultBwlimit: string;
  defaultChecksum: boolean;
  defaultIgnoreExisting: boolean;
  maxConcurrentJobs: number;
  disablePasswordLogin: boolean;
}

export function getSettings(): AppSettings {
  const rows = db.prepare('SELECT key, value_json FROM settings').all() as Array<{
    key: string;
    value_json: string;
  }>;
  const map: Record<string, unknown> = {};
  for (const row of rows) {
    try {
      map[row.key] = JSON.parse(row.value_json);
    } catch {
      map[row.key] = row.value_json;
    }
  }
  const parsedMultiThread =
    map.defaultMultiThreadStreams !== undefined ? Number(map.defaultMultiThreadStreams) : 0;

  return {
    theme: (map.theme as AppSettings['theme']) || 'dark',
    language: (map.language as AppSettings['language']) || 'pt-BR',
    defaultTransfers: Number(map.defaultTransfers) || 8,
    defaultCheckers: Number(map.defaultCheckers) || 8,
    defaultBufferSizeMb: Number(map.defaultBufferSizeMb) || 64,
    defaultMultiThreadStreams:
      Number.isFinite(parsedMultiThread) && parsedMultiThread >= 0 ? parsedMultiThread : 0,
    defaultOrderBy:
      typeof map.defaultOrderBy === 'string' && map.defaultOrderBy.trim()
        ? map.defaultOrderBy.trim()
        : 'size,mixed,50',
    defaultFastList: map.defaultFastList !== undefined ? Boolean(map.defaultFastList) : true,
    defaultBwlimit: typeof map.defaultBwlimit === 'string' ? map.defaultBwlimit : '',
    defaultChecksum: Boolean(map.defaultChecksum),
    defaultIgnoreExisting: Boolean(map.defaultIgnoreExisting),
    maxConcurrentJobs: Number(map.maxConcurrentJobs) || config.maxConcurrentJobs,
    disablePasswordLogin: Boolean(map.disablePasswordLogin),
  };
}

export function updateSettings(partial: Partial<AppSettings>): AppSettings {
  const upsert = db.prepare(
    `INSERT INTO settings (key, value_json, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`
  );
  db.exec('BEGIN');
  try {
    for (const [k, v] of Object.entries(partial)) {
      if (v !== undefined) {
        upsert.run(k, JSON.stringify(v));
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return getSettings();
}
