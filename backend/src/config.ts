import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  TZ: z.string().default('America/Sao_Paulo'),
  ADMIN_USER: z.string().min(1).default('admin'),
  ADMIN_PASSWORD: z.string().min(4).default('admin123'),
  SESSION_SECRET: z.string().optional(),
  COOKIE_SECURE: z.enum(['auto', 'true', 'false']).default('auto'),
  TRUST_PROXY: z
    .string()
    .default('true')
    .transform((v) => v === 'true' || v === '1'),
  DATA_DIR: z.string().default('./data'),
  STATIC_DIR: z.string().optional(),
  RCLONE_RC_URL: z.string().url().default('http://rclone:5572'),
  RCLONE_RC_USER: z.string().default('rclone_rc'),
  RCLONE_RC_PASS: z.string().default('rclone_rc_secret'),
  MAX_CONCURRENT_JOBS: z.coerce.number().int().min(1).max(10).default(2),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
  CORS_ORIGIN: z.string().optional(),
});

const parsed = envSchema.parse(process.env);

const resolvedDataDir = path.resolve(parsed.DATA_DIR);
fs.mkdirSync(resolvedDataDir, { recursive: true });

function loadOrCreateSessionSecret(): string {
  if (parsed.SESSION_SECRET && parsed.SESSION_SECRET.length >= 24) {
    return parsed.SESSION_SECRET;
  }
  const secretPath = path.join(resolvedDataDir, '.session_secret');
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
  } catch {
    // fall through and regenerate
  }
  const generated = crypto.randomBytes(48).toString('hex');
  try {
    fs.writeFileSync(secretPath, generated, { mode: 0o600 });
  } catch {
    // ignore if readonly
  }
  return generated;
}

export const config = {
  port: parsed.PORT,
  host: parsed.HOST,
  nodeEnv: parsed.NODE_ENV,
  timezone: parsed.TZ,
  adminUser: parsed.ADMIN_USER,
  adminPassword: parsed.ADMIN_PASSWORD,
  usingDefaultPassword: parsed.ADMIN_PASSWORD === 'admin123',
  sessionSecret: loadOrCreateSessionSecret(),
  cookieSecure: parsed.COOKIE_SECURE,
  trustProxy: parsed.TRUST_PROXY,
  dataDir: resolvedDataDir,
  staticDir: parsed.STATIC_DIR ? path.resolve(parsed.STATIC_DIR) : undefined,
  rcloneRcUrl: parsed.RCLONE_RC_URL.replace(/\/+$/, ''),
  rcloneRcUser: parsed.RCLONE_RC_USER,
  rcloneRcPass: parsed.RCLONE_RC_PASS,
  maxConcurrentJobs: parsed.MAX_CONCURRENT_JOBS,
  sessionTtlMs: parsed.SESSION_TTL_HOURS * 60 * 60 * 1000,
  corsOrigin: parsed.CORS_ORIGIN,
} as const;
