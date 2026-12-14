import crypto from 'node:crypto';

const SCRYPT_KEYLEN = 64;
const SCRYPT_COST = 16384;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLEL = 1;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto
    .scryptSync(password, salt, SCRYPT_KEYLEN, {
      N: SCRYPT_COST,
      r: SCRYPT_BLOCK_SIZE,
      p: SCRYPT_PARALLEL,
    })
    .toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_COST,
    r: SCRYPT_BLOCK_SIZE,
    p: SCRYPT_PARALLEL,
  });
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, original);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

const SENSITIVE_KEY_PATTERNS = [
  /token/i,
  /pass/i,
  /secret/i,
  /key$/i,
  /private/i,
  /credential/i,
  /pem/i,
  /auth/i,
  /sas_url/i,
  /cookie/i,
  /^2fa$/i,
];

export function isSensitiveKey(key: string): boolean {
  if (key === 'type' || key === 'provider' || key === 'endpoint' || key === 'region' || key === 'vendor') {
    return false;
  }
  return SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

export const MASKED_PLACEHOLDER = '••••••••';

/**
 * Strips all secret values from an rclone remote configuration before returning
 * metadata to the frontend, indicating only whether a secret field is configured.
 */
export function sanitizeRemoteConfig(raw: Record<string, unknown>): {
  safeParams: Record<string, string>;
  configuredSecrets: string[];
} {
  const safeParams: Record<string, string> = {};
  const configuredSecrets: string[] = [];

  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined || value === null) continue;
    const strVal = typeof value === 'string' ? value : JSON.stringify(value);
    if (isSensitiveKey(key)) {
      if (strVal.trim().length > 0) {
        configuredSecrets.push(key);
      }
    } else {
      safeParams[key] = strVal;
    }
  }

  return { safeParams, configuredSecrets };
}
