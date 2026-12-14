import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { getSettings, updateSettings } from '../db/database.js';
import { config } from '../config.js';
import { rclone } from '../services/rcloneClient.js';
import { syncRcloneGlobalOptions } from '../services/remoteTuner.js';

const updateSettingsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  language: z.enum(['pt-BR', 'en-US']).optional(),
  defaultTransfers: z.coerce.number().int().min(1).max(64).optional(),
  defaultCheckers: z.coerce.number().int().min(1).max(64).optional(),
  defaultBufferSizeMb: z.coerce.number().int().min(4).max(512).optional(),
  defaultMultiThreadStreams: z.coerce.number().int().min(0).max(32).optional(),
  defaultOrderBy: z.string().max(64).optional(),
  defaultFastList: z.boolean().optional(),
  defaultBwlimit: z.string().max(32).optional(),
  defaultChecksum: z.boolean().optional(),
  defaultIgnoreExisting: z.boolean().optional(),
  maxConcurrentJobs: z.coerce.number().int().min(1).max(10).optional(),
  disablePasswordLogin: z.boolean().optional(),
});

export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  // Unauthenticated lightweight healthcheck for Docker HEALTHCHECK and load balancers
  app.get('/api/system/health', async (_request, reply) => {
    const rcloneOk = await rclone.ping();
    const status = rcloneOk ? 'ok' : 'degraded';
    return reply.code(rcloneOk ? 200 : 503).send({
      status,
      rcloneConnected: rcloneOk,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/system/info', { preHandler: requireAuth }, async () => {
    const [rcloneVersion, remotes] = await Promise.all([
      rclone.version().catch(() => null),
      rclone.listRemotes().catch(() => []),
    ]);

    return {
      appVersion: '1.0.0',
      timezone: config.timezone,
      trustProxy: config.trustProxy,
      rcloneConnected: Boolean(rcloneVersion),
      rcloneVersion: rcloneVersion?.version ?? null,
      remotesCount: remotes.length,
    };
  });

  app.get('/api/settings', { preHandler: requireAuth }, async () => {
    return { settings: getSettings() };
  });

  app.put('/api/settings', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = updateSettingsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Configurações inválidas.',
        code: 'VALIDATION_ERROR',
      });
    }
    if (parsed.data.disablePasswordLogin && !config.oidc.enabled) {
      return reply.code(400).send({
        error:
          'Configure o SSO/OIDC (OIDC_ISSUER_URL e OIDC_CLIENT_ID) antes de desativar o login por usuário e senha.',
        code: 'OIDC_REQUIRED',
      });
    }
    const settings = updateSettings(parsed.data);
    void syncRcloneGlobalOptions().catch(() => undefined);
    return { settings };
  });
}
