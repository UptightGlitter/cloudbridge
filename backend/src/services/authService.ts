import crypto from 'node:crypto';
import { db } from '../db/database.js';
import { config } from '../config.js';
import { generateSessionToken, hashPassword, hashToken, verifyPassword } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes

export interface AuthUser {
  id: number;
  username: string;
}

export interface SessionInfo {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string;
  current: boolean;
}

function getAttemptKeys(ip: string, username: string): string[] {
  const cleanUser = username.trim().toLowerCase();
  return [`ip:${ip}`, `user:${cleanUser}:${ip}`];
}

function checkLockout(ip: string, username: string): void {
  const now = Date.now();
  const stmt = db.prepare('SELECT attempts, locked_until FROM login_attempts WHERE key = ?');
  for (const key of getAttemptKeys(ip, username)) {
    const row = stmt.get(key) as { attempts: number; locked_until: string | null } | undefined;
    if (row?.locked_until) {
      const unlockMs = Date.parse(row.locked_until);
      if (unlockMs > now) {
        const remainingMinutes = Math.ceil((unlockMs - now) / 60_000);
        throw new AppError(
          `Muitas tentativas de login. Tente novamente em ${remainingMinutes} minuto(s).`,
          429,
          'LOGIN_LOCKED',
          { retryAfterSeconds: Math.ceil((unlockMs - now) / 1000) }
        );
      }
    }
  }
}

function recordFailedAttempt(ip: string, username: string): void {
  const nowIso = new Date().toISOString();
  const getStmt = db.prepare('SELECT attempts, locked_until FROM login_attempts WHERE key = ?');
  const upsertStmt = db.prepare(
    `INSERT INTO login_attempts (key, attempts, locked_until, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       attempts = excluded.attempts,
       locked_until = excluded.locked_until,
       updated_at = excluded.updated_at`
  );

  for (const key of getAttemptKeys(ip, username)) {
    const existing = getStmt.get(key) as { attempts: number; locked_until: string | null } | undefined;
    let attempts = (existing?.attempts ?? 0) + 1;
    // Reset counter if a previous lockout already expired
    if (existing?.locked_until && Date.parse(existing.locked_until) <= Date.now()) {
      attempts = 1;
    }
    const lockedUntil =
      attempts >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCKOUT_DURATION_MS).toISOString() : null;
    upsertStmt.run(key, attempts, lockedUntil, nowIso);
  }
}

function clearAttempts(ip: string, username: string): void {
  const delStmt = db.prepare('DELETE FROM login_attempts WHERE key = ?');
  for (const key of getAttemptKeys(ip, username)) {
    delStmt.run(key);
  }
}

export function login(
  username: string,
  password: string,
  meta: { ip: string; userAgent?: string }
): { token: string; user: AuthUser; sessionId: string; expiresAt: string } {
  checkLockout(meta.ip, username);

  const userRow = db
    .prepare('SELECT id, username, password_hash FROM users WHERE username = ?')
    .get(username.trim()) as { id: number; username: string; password_hash: string } | undefined;

  if (
    !userRow ||
    userRow.password_hash.startsWith('!') ||
    !verifyPassword(password, userRow.password_hash)
  ) {
    recordFailedAttempt(meta.ip, username);
    throw new AppError('Usuário ou senha inválidos.', 401, 'INVALID_CREDENTIALS');
  }

  clearAttempts(meta.ip, username);
  return createSessionForUser({ id: userRow.id, username: userRow.username }, meta);
}

function createSessionForUser(
  user: AuthUser,
  meta: { ip: string; userAgent?: string }
): { token: string; user: AuthUser; sessionId: string; expiresAt: string } {
  const token = generateSessionToken();
  const tokenHash = hashToken(token);
  const sessionId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + config.sessionTtlMs).toISOString();

  db.prepare(
    `INSERT INTO sessions (id, token_hash, user_id, ip_address, user_agent, created_at, expires_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(sessionId, tokenHash, user.id, meta.ip, meta.userAgent ?? null, nowIso, expiresAt, nowIso);

  return {
    token,
    sessionId,
    expiresAt,
    user,
  };
}

export function loginWithOidcIdentity(
  username: string,
  meta: { ip: string; userAgent?: string }
): { token: string; user: AuthUser; sessionId: string; expiresAt: string } {
  const cleanUsername = username.trim().slice(0, 120) || 'sso-user';
  let userRow = db
    .prepare('SELECT id, username FROM users WHERE username = ?')
    .get(cleanUsername) as { id: number; username: string } | undefined;

  if (!userRow) {
    // Provision an SSO-only account (the leading "!" prevents local password verification)
    const info = db
      .prepare(`INSERT INTO users (username, password_hash) VALUES (?, '!oidc-only!')`)
      .run(cleanUsername);
    userRow = { id: Number(info.lastInsertRowid), username: cleanUsername };
  }

  return createSessionForUser(userRow, meta);
}

export function validateSession(token: string): { user: AuthUser; sessionId: string } | null {
  if (!token || token.length < 16) return null;
  const tokenHash = hashToken(token);

  const row = db
    .prepare(
      `SELECT s.id as session_id, s.expires_at, u.id as user_id, u.username
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as
    | { session_id: string; expires_at: string; user_id: number; username: string }
    | undefined;

  if (!row) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id);
    return null;
  }

  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(new Date().toISOString(), row.session_id);
  return {
    sessionId: row.session_id,
    user: { id: row.user_id, username: row.username },
  };
}

export function logoutSession(sessionId: string): void {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
}

export function revokeOtherSessions(userId: number, keepSessionId: string): number {
  const res = db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(userId, keepSessionId);
  return Number(res.changes);
}

export function listSessions(userId: number, currentSessionId: string): SessionInfo[] {
  const rows = db
    .prepare(
      `SELECT id, ip_address, user_agent, created_at, expires_at, last_seen_at
       FROM sessions
       WHERE user_id = ? AND expires_at > ?
       ORDER BY last_seen_at DESC`
    )
    .all(userId, new Date().toISOString()) as Array<{
    id: string;
    ip_address: string | null;
    user_agent: string | null;
    created_at: string;
    expires_at: string;
    last_seen_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    ipAddress: r.ip_address,
    userAgent: r.user_agent,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    lastSeenAt: r.last_seen_at,
    current: r.id === currentSessionId,
  }));
}

export function changePassword(userId: number, currentPassword: string, newPassword: string): void {
  if (newPassword.length < 8) {
    throw new AppError('A nova senha deve ter pelo menos 8 caracteres.', 400, 'WEAK_PASSWORD');
  }
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId) as
    | { password_hash: string }
    | undefined;
  if (!row || !verifyPassword(currentPassword, row.password_hash)) {
    throw new AppError('Senha atual incorreta.', 400, 'INVALID_CURRENT_PASSWORD');
  }
  const newHash = hashPassword(newPassword);
  db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(newHash, userId);
}

export function cleanupExpiredSessions(): void {
  const nowIso = new Date().toISOString();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso);
  db.prepare('DELETE FROM login_attempts WHERE locked_until IS NOT NULL AND locked_until <= ?').run(nowIso);
}
