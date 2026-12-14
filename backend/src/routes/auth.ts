import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { getSettings } from '../db/database.js';
import {
  changePassword,
  listSessions,
  login,
  loginWithOidcIdentity,
  logoutSession,
  revokeOtherSessions,
} from '../services/authService.js';
import {
  completeOidcCallback,
  OIDC_STATE_COOKIE,
  startOidcAuthorization,
} from '../services/oidcService.js';
import { isSecureRequest, requireAuth, SESSION_COOKIE_NAME } from '../middleware/auth.js';

function isPasswordLoginDisabled(): boolean {
  if (!config.oidc.enabled) return false;
  return config.oidc.disablePasswordLogin || getSettings().disablePasswordLogin;
}

const loginSchema = z.object({
  username: z.string().min(1, 'Informe o usuário.').max(100),
  password: z.string().min(1, 'Informe a senha.').max(200),
});

const passwordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'A nova senha deve ter no mínimo 8 caracteres.').max(200),
});

export async function authRoutes(app: FastifyInstance): Promise<void> {
  // Public endpoint for LoginPage to know available sign-in methods
  app.get('/api/auth/providers', async () => {
    const disabled = isPasswordLoginDisabled();
    return {
      passwordEnabled: !disabled,
      passwordLockedByEnv: config.oidc.disablePasswordLogin,
      oidc: {
        enabled: config.oidc.enabled,
        name: config.oidc.providerName,
        loginUrl: '/api/auth/oidc/login',
      },
    };
  });

  app.get('/api/auth/oidc/login', async (request, reply) => {
    if (!config.oidc.enabled) {
      return reply.redirect('/?sso_error=' + encodeURIComponent('SSO/OIDC não está configurado.'));
    }
    try {
      const { authorizationUrl, txCookieValue } = await startOidcAuthorization(request);
      reply.setCookie(OIDC_STATE_COOKIE, txCookieValue, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isSecureRequest(request),
        path: '/api/auth/oidc',
        maxAge: 600,
      });
      return reply.redirect(authorizationUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao iniciar autenticação SSO.';
      request.log.error({ err }, 'OIDC authorization start failed');
      return reply.redirect('/?sso_error=' + encodeURIComponent(msg));
    }
  });

  app.get('/api/auth/oidc/callback', async (request, reply) => {
    const query = request.query as {
      code?: string;
      state?: string;
      error?: string;
      error_description?: string;
    };

    const txId = request.cookies?.[OIDC_STATE_COOKIE];
    reply.clearCookie(OIDC_STATE_COOKIE, { path: '/api/auth/oidc' });

    if (query.error) {
      const desc = query.error_description || query.error;
      return reply.redirect('/?sso_error=' + encodeURIComponent(`SSO recusado: ${desc}`));
    }

    try {
      const identity = await completeOidcCallback({
        txId,
        code: query.code,
        state: query.state,
      });

      const session = loginWithOidcIdentity(identity.username, {
        ip: request.ip,
        userAgent: request.headers['user-agent'],
      });

      reply.setCookie(SESSION_COOKIE_NAME, session.token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isSecureRequest(request),
        path: '/',
        maxAge: Math.floor(config.sessionTtlMs / 1000),
      });

      return reply.redirect('/');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha na autenticação SSO.';
      request.log.warn({ err }, 'OIDC callback failed');
      return reply.redirect('/?sso_error=' + encodeURIComponent(msg));
    }
  });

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
      if (isPasswordLoginDisabled()) {
        return reply.code(403).send({
          error: `Login local por senha está desativado. Utilize "${config.oidc.providerName}".`,
          code: 'PASSWORD_LOGIN_DISABLED',
        });
      }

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
      usingDefaultPassword: config.usingDefaultPassword && !isPasswordLoginDisabled(),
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
