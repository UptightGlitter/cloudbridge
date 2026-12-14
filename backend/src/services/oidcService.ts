import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { AppError } from '../utils/errors.js';

export const OIDC_STATE_COOKIE = 'cb_oidc_tx';
const TRANSACTION_TTL_MS = 10 * 60 * 1000; // 10 minutes
const DISCOVERY_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const JWKS_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

interface OidcDiscoveryDocument {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  jwks_uri: string;
}

interface JwkKey {
  kid?: string;
  kty: string;
  alg?: string;
  use?: string;
  [key: string]: unknown;
}

interface PendingTransaction {
  state: string;
  nonce: string;
  codeVerifier: string;
  redirectUri: string;
  expiresAt: number;
}

export interface OidcIdentity {
  sub: string;
  username: string;
  email?: string;
  name?: string;
  groups: string[];
}

const pendingTransactions = new Map<string, PendingTransaction>();

let cachedDiscovery: { doc: OidcDiscoveryDocument; fetchedAt: number } | null = null;
let cachedJwks: { keys: JwkKey[]; fetchedAt: number } | null = null;

function base64UrlEncode(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

function cleanupExpiredTransactions(): void {
  const now = Date.now();
  for (const [key, tx] of pendingTransactions.entries()) {
    if (tx.expiresAt <= now) {
      pendingTransactions.delete(key);
    }
  }
}

export function resolveCallbackUrl(request: FastifyRequest): string {
  if (config.oidc.callbackUrl) {
    return config.oidc.callbackUrl;
  }
  const forwardedProto = request.headers['x-forwarded-proto'];
  const proto =
    typeof forwardedProto === 'string' && forwardedProto.trim()
      ? forwardedProto.split(',')[0].trim()
      : request.protocol;
  const forwardedHost = request.headers['x-forwarded-host'];
  const host =
    typeof forwardedHost === 'string' && forwardedHost.trim()
      ? forwardedHost.split(',')[0].trim()
      : request.headers.host;

  if (!host) {
    throw new AppError(
      'Não foi possível determinar a URL de callback OIDC. Defina OIDC_CALLBACK_URL.',
      500,
      'OIDC_CALLBACK_MISSING'
    );
  }
  return `${proto}://${host}/api/auth/oidc/callback`;
}

async function getDiscoveryDocument(): Promise<OidcDiscoveryDocument> {
  if (cachedDiscovery && Date.now() - cachedDiscovery.fetchedAt < DISCOVERY_CACHE_TTL_MS) {
    return cachedDiscovery.doc;
  }

  const discoveryUrl = `${config.oidc.issuerUrl}/.well-known/openid-configuration`;
  const res = await fetch(discoveryUrl, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    throw new AppError(
      `Falha ao consultar OIDC discovery (${res.status}). Verifique OIDC_ISSUER_URL.`,
      502,
      'OIDC_DISCOVERY_FAILED'
    );
  }

  const doc = (await res.json()) as Partial<OidcDiscoveryDocument>;
  if (!doc.issuer || !doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) {
    throw new AppError(
      'Documento OIDC discovery incompleto retornado pelo provedor.',
      502,
      'OIDC_DISCOVERY_INVALID'
    );
  }

  const normalized: OidcDiscoveryDocument = {
    issuer: doc.issuer,
    authorization_endpoint: doc.authorization_endpoint,
    token_endpoint: doc.token_endpoint,
    userinfo_endpoint: doc.userinfo_endpoint,
    jwks_uri: doc.jwks_uri,
  };
  cachedDiscovery = { doc: normalized, fetchedAt: Date.now() };
  return normalized;
}

async function getJwks(jwksUri: string, forceRefresh = false): Promise<JwkKey[]> {
  if (!forceRefresh && cachedJwks && Date.now() - cachedJwks.fetchedAt < JWKS_CACHE_TTL_MS) {
    return cachedJwks.keys;
  }

  const res = await fetch(jwksUri, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new AppError(`Falha ao obter chaves JWKS do provedor OIDC (${res.status}).`, 502, 'OIDC_JWKS_FAILED');
  }
  const body = (await res.json()) as { keys?: JwkKey[] };
  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    throw new AppError('JWKS vazio retornado pelo provedor OIDC.', 502, 'OIDC_JWKS_EMPTY');
  }
  cachedJwks = { keys: body.keys, fetchedAt: Date.now() };
  return body.keys;
}

function verifyJwtSignature(
  signingInput: string,
  signature: Buffer,
  alg: string,
  jwk: JwkKey
): boolean {
  const publicKey = crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: 'jwk' });
  const data = Buffer.from(signingInput, 'utf8');

  if (alg === 'EdDSA') {
    return crypto.verify(null, data, publicKey, signature);
  }
  if (alg === 'RS256' || alg === 'RS384' || alg === 'RS512') {
    const digest = alg === 'RS256' ? 'sha256' : alg === 'RS384' ? 'sha384' : 'sha512';
    return crypto.verify(digest, data, publicKey, signature);
  }
  if (alg === 'PS256' || alg === 'PS384' || alg === 'PS512') {
    const digest = alg === 'PS256' ? 'sha256' : alg === 'PS384' ? 'sha384' : 'sha512';
    return crypto.verify(
      digest,
      data,
      {
        key: publicKey,
        padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
        saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
      },
      signature
    );
  }
  if (alg === 'ES256' || alg === 'ES384' || alg === 'ES512') {
    const digest = alg === 'ES256' ? 'sha256' : alg === 'ES384' ? 'sha384' : 'sha512';
    return crypto.verify(
      digest,
      data,
      {
        key: publicKey,
        dsaEncoding: 'ieee-p1363',
      },
      signature
    );
  }

  throw new AppError(`Algoritmo de assinatura JWT não suportado: ${alg}`, 401, 'OIDC_UNSUPPORTED_ALG');
}

async function verifyIdToken(
  idToken: string,
  discovery: OidcDiscoveryDocument,
  expectedNonce: string
): Promise<Record<string, unknown>> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new AppError('ID token OIDC inválido.', 401, 'OIDC_INVALID_TOKEN');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as Record<string, unknown>;
  const signature = base64UrlDecode(sigB64);

  if (!header.alg || header.alg === 'none') {
    throw new AppError('ID token sem assinatura válida.', 401, 'OIDC_UNSIGNED_TOKEN');
  }

  // Locate matching JWK (retry once with cache refresh on key rotation)
  let keys = await getJwks(discovery.jwks_uri, false);
  let matching = keys.filter((k) => (!header.kid || k.kid === header.kid) && (!k.use || k.use === 'sig'));
  if (matching.length === 0) {
    keys = await getJwks(discovery.jwks_uri, true);
    matching = keys.filter((k) => (!header.kid || k.kid === header.kid) && (!k.use || k.use === 'sig'));
  }
  if (matching.length === 0) {
    throw new AppError('Chave pública correspondente ao ID token não encontrada no JWKS.', 401, 'OIDC_KEY_NOT_FOUND');
  }

  const signingInput = `${headerB64}.${payloadB64}`;
  const validSig = matching.some((jwk) => {
    try {
      return verifyJwtSignature(signingInput, signature, header.alg!, jwk);
    } catch {
      return false;
    }
  });

  if (!validSig) {
    throw new AppError('Assinatura do ID token OIDC inválida.', 401, 'OIDC_INVALID_SIGNATURE');
  }

  // Validate standard OIDC claims (iss, aud, exp, nonce)
  const expectedIssuer = discovery.issuer.replace(/\/+$/, '');
  const tokenIssuer = typeof payload.iss === 'string' ? payload.iss.replace(/\/+$/, '') : '';
  if (tokenIssuer !== expectedIssuer) {
    throw new AppError('Issuer (iss) do ID token não confere com o provedor configurado.', 401, 'OIDC_ISS_MISMATCH');
  }

  const aud = payload.aud;
  const audValid = Array.isArray(aud)
    ? aud.includes(config.oidc.clientId)
    : aud === config.oidc.clientId;
  if (!audValid) {
    throw new AppError('Audience (aud) do ID token não confere com OIDC_CLIENT_ID.', 401, 'OIDC_AUD_MISMATCH');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  if (exp < nowSec - 60) {
    throw new AppError('ID token OIDC expirado.', 401, 'OIDC_TOKEN_EXPIRED');
  }

  if (payload.nonce !== expectedNonce) {
    throw new AppError('Nonce do ID token inválido (possível replay).', 401, 'OIDC_NONCE_MISMATCH');
  }

  return payload;
}

export async function startOidcAuthorization(request: FastifyRequest): Promise<{
  authorizationUrl: string;
  txCookieValue: string;
}> {
  if (!config.oidc.enabled) {
    throw new AppError('Login SSO/OIDC não está configurado.', 400, 'OIDC_DISABLED');
  }

  cleanupExpiredTransactions();
  const discovery = await getDiscoveryDocument();
  const redirectUri = resolveCallbackUrl(request);

  const txId = crypto.randomBytes(24).toString('hex');
  const state = crypto.randomBytes(24).toString('hex');
  const nonce = crypto.randomBytes(24).toString('hex');
  const codeVerifier = base64UrlEncode(crypto.randomBytes(48));
  const codeChallenge = base64UrlEncode(crypto.createHash('sha256').update(codeVerifier).digest());

  pendingTransactions.set(txId, {
    state,
    nonce,
    codeVerifier,
    redirectUri,
    expiresAt: Date.now() + TRANSACTION_TTL_MS,
  });

  const url = new URL(discovery.authorization_endpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.oidc.clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', config.oidc.scopes);
  url.searchParams.set('state', state);
  url.searchParams.set('nonce', nonce);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');

  return {
    authorizationUrl: url.toString(),
    txCookieValue: txId,
  };
}

export async function completeOidcCallback(params: {
  txId: string | undefined;
  code: string | undefined;
  state: string | undefined;
}): Promise<OidcIdentity> {
  if (!config.oidc.enabled) {
    throw new AppError('Login SSO/OIDC não está configurado.', 400, 'OIDC_DISABLED');
  }
  cleanupExpiredTransactions();

  if (!params.txId || !params.code || !params.state) {
    throw new AppError('Parâmetros de retorno OIDC ausentes ou expirados.', 400, 'OIDC_BAD_CALLBACK');
  }

  const tx = pendingTransactions.get(params.txId);
  pendingTransactions.delete(params.txId);

  if (!tx || tx.expiresAt <= Date.now()) {
    throw new AppError('Sessão de autenticação SSO expirada. Tente novamente.', 400, 'OIDC_TX_EXPIRED');
  }

  const stateBufA = Buffer.from(tx.state);
  const stateBufB = Buffer.from(params.state);
  if (stateBufA.length !== stateBufB.length || !crypto.timingSafeEqual(stateBufA, stateBufB)) {
    throw new AppError('Estado OIDC inválido (proteção CSRF).', 400, 'OIDC_STATE_MISMATCH');
  }

  const discovery = await getDiscoveryDocument();

  // Exchange authorization code for tokens (supports both confidential and public PKCE clients)
  const form = new URLSearchParams();
  form.set('grant_type', 'authorization_code');
  form.set('code', params.code);
  form.set('redirect_uri', tx.redirectUri);
  form.set('client_id', config.oidc.clientId);
  form.set('code_verifier', tx.codeVerifier);
  if (config.oidc.clientSecret) {
    form.set('client_secret', config.oidc.clientSecret);
  }

  const tokenRes = await fetch(discovery.token_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: form.toString(),
    signal: AbortSignal.timeout(15_000),
  });

  if (!tokenRes.ok) {
    throw new AppError(
      `Falha ao trocar código de autorização no provedor OIDC (HTTP ${tokenRes.status}).`,
      401,
      'OIDC_TOKEN_EXCHANGE_FAILED'
    );
  }

  const tokenData = (await tokenRes.json()) as {
    id_token?: string;
    access_token?: string;
  };

  if (!tokenData.id_token) {
    throw new AppError('Provedor OIDC não retornou id_token.', 401, 'OIDC_NO_ID_TOKEN');
  }

  const idClaims = await verifyIdToken(tokenData.id_token, discovery, tx.nonce);

  // Enrich with /userinfo if available
  let userinfo: Record<string, unknown> = {};
  if (discovery.userinfo_endpoint && tokenData.access_token) {
    try {
      const uiRes = await fetch(discovery.userinfo_endpoint, {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (uiRes.ok) {
        userinfo = (await uiRes.json()) as Record<string, unknown>;
      }
    } catch {
      // Non-fatal: fall back to verified ID token claims
    }
  }

  const claims = { ...idClaims, ...userinfo };
  const sub = typeof claims.sub === 'string' ? claims.sub : '';
  if (!sub) {
    throw new AppError('Claim "sub" ausente na resposta OIDC.', 401, 'OIDC_NO_SUB');
  }

  const email = typeof claims.email === 'string' ? claims.email.trim() : undefined;
  const preferredUsername =
    typeof claims.preferred_username === 'string' ? claims.preferred_username.trim() : undefined;
  const name = typeof claims.name === 'string' ? claims.name.trim() : undefined;
  const rawGroups = Array.isArray(claims.groups)
    ? claims.groups.filter((g): g is string => typeof g === 'string')
    : [];

  // Enforce optional allowlists
  if (config.oidc.allowedUsers.length > 0) {
    const candidates = [email, preferredUsername, sub]
      .filter((v): v is string => Boolean(v))
      .map((v) => v.toLowerCase());
    const allowed = candidates.some((c) => config.oidc.allowedUsers.includes(c));
    if (!allowed) {
      throw new AppError(
        'Seu usuário não está autorizado a acessar esta instância do CloudBridge.',
        403,
        'OIDC_USER_NOT_ALLOWED'
      );
    }
  }

  if (config.oidc.allowedGroups.length > 0) {
    const lowerGroups = rawGroups.map((g) => g.toLowerCase());
    const allowed = lowerGroups.some((g) => config.oidc.allowedGroups.includes(g));
    if (!allowed) {
      throw new AppError(
        'Seu grupo não possui permissão para acessar esta instância do CloudBridge.',
        403,
        'OIDC_GROUP_NOT_ALLOWED'
      );
    }
  }

  const username = preferredUsername || email || name || `sso-${sub.slice(0, 12)}`;
  return {
    sub,
    username,
    email,
    name,
    groups: rawGroups,
  };
}
