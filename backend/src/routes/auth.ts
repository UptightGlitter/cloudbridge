import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import {
  changePassword,
  listSessions,
  login,
  logoutSession,
  revokeOtherSessions,
} from '../services/authService.js';
import { isSecureRequest, requireAuth, SESSION_COOKIE_NAME } from '../middleware/auth.js';

const loginSchema = z.object({
  username: z.string().min(1, 'Informe o usuário.').max(100),
  password: z.string().min(1, 'Informe a senha.').max(200),
});

const passwordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'A nova senha deve ter no mínimo 8 caracteres.').max(200),
});

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/api/auth/login',
    {
      config: {
        rateLimit: {
          max: 15,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const parsed = loginSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: parsed.error.issues[0]?.message || 'Dados inválidos.',
          code: 'VALIDATION_ERROR',
        });
      }

      const result = login(parsed.data.username, parsed.data.password, {
        ip: request.ip,
        userAgent: request.headers['user-agent'],
      });

      reply.setCookie(SESSION_COOKIE_NAME, result.token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isSecureRequest(request),
        path: '/',
        maxAge: Math.floor(config.sessionTtlMs / 1000),
      });

      return {
        user: result.user,
        expiresAt: result.expiresAt,
        usingDefaultPassword: config.usingDefaultPassword,
      };
    }
  );

  app.post('/api/auth/logout', { preHandler: requireAuth }, async (request, reply) => {
    if (request.sessionId) {
      logoutSession(request.sessionId);
    }
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', { preHandler: requireAuth }, async (request) => {
    return {
      user: request.authUser,
      usingDefaultPassword: config.usingDefaultPassword,
    };
  });

  app.post('/api/auth/password', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = passwordSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Dados inválidos.',
        code: 'VALIDATION_ERROR',
      });
    }
    changePassword(request.authUser!.id, parsed.data.currentPassword, parsed.data.newPassword);
    return { ok: true };
  });

  app.get('/api/auth/sessions', { preHandler: requireAuth }, async (request) => {
    return {
      sessions: listSessions(request.authUser!.id, request.sessionId!),
    };
  });

  app.delete('/api/auth/sessions/others', { preHandler: requireAuth }, async (request) => {
    const revoked = revokeOtherSessions(request.authUser!.id, request.sessionId!);
    return { ok: true, revoked };
  });
}
