import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { validateSession, type AuthUser } from '../services/authService.js';

export const SESSION_COOKIE_NAME = 'cb_session';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser;
    sessionId?: string;
  }
}

export function isSecureRequest(request: FastifyRequest): boolean {
  if (config.cookieSecure === 'true') return true;
  if (config.cookieSecure === 'false') return false;
  const proto = request.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return request.protocol === 'https';
}

export async function requireAuth(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const token = request.cookies?.[SESSION_COOKIE_NAME];
  if (!token) {
    return reply.code(401).send({ error: 'Não autenticado.', code: 'UNAUTHORIZED' });
  }
  const session = validateSession(token);
  if (!session) {
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return reply.code(401).send({ error: 'Sessão expirada. Faça login novamente.', code: 'SESSION_EXPIRED' });
  }
  request.authUser = session.user;
  request.sessionId = session.sessionId;
}
