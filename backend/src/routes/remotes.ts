import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { rclone, normalizeRemoteName } from '../services/rcloneClient.js';
import {
  PROVIDERS,
  buildCustomOAuthUrl,
  discoverOneDriveDrive,
  discoverPcloudHostname,
  exchangeCustomOAuthCode,
  getProviderById,
  parseRcloneConf,
} from '../services/remoteProviders.js';
import { MASKED_PLACEHOLDER, sanitizeRemoteConfig } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';

const createRemoteSchema = z.object({
  name: z
    .string()
    .min(1, 'Informe um nome para a nuvem.')
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Use apenas letras, números, ponto, hífen ou sublinhado.'),
  providerId: z.string().min(1),
  parameters: z.record(z.string()).default({}),
});

const updateRemoteSchema = z.object({
  parameters: z.record(z.string()),
});

const oauthUrlSchema = z.object({
  providerId: z.string().min(1),
  clientId: z.string().min(1, 'Informe o Client ID.'),
  redirectUri: z.string().url('Informe uma Redirect URI válida.'),
  scope: z.string().optional(),
});

const oauthExchangeSchema = z.object({
  providerId: z.string().min(1),
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
  code: z.string().min(1),
  redirectUri: z.string().url(),
});

const importConfSchema = z.object({
  content: z.string().min(1, 'O conteúdo do rclone.conf está vazio.').max(2 * 1024 * 1024),
  overwrite: z.boolean().default(false),
  selectedNames: z.array(z.string()).optional(),
});

/**
 * Extracts and validates the OAuth JSON token even if the user pasted
 * surrounding `rclone authorize` banner text or line-wrapped terminal output.
 */
function validateOAuthTokenIfPresent(parameters: Record<string, string>): void {
  if (parameters.token && parameters.token !== MASKED_PLACEHOLDER) {
    let candidate = parameters.token.trim();
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      candidate = candidate.slice(firstBrace, lastBrace + 1);
    }
    // Remove accidental line breaks from narrow terminal copy/paste
    const singleLine = candidate.replace(/[\r\n]+/g, '');
    try {
      const parsed = JSON.parse(singleLine) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || !parsed.access_token) {
        throw new Error('missing access_token');
      }
      parameters.token = JSON.stringify(parsed);
    } catch {
      throw new AppError(
        'Token OAuth inválido. Cole o objeto JSON completo (contendo "access_token") gerado pelo rclone authorize.',
        400,
        'INVALID_OAUTH_TOKEN'
      );
    }
  }
}

export async function remotesRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/remotes/providers', { preHandler: requireAuth }, async () => {
    return { providers: PROVIDERS };
  });

  app.get('/api/remotes', { preHandler: requireAuth }, async (request) => {
    const query = request.query as { withAbout?: string };
    const withAbout = query.withAbout === '1' || query.withAbout === 'true';

    const [remoteNames, dumped] = await Promise.all([
      rclone.listRemotes(),
      rclone.dumpConfig().catch(() => ({} as Record<string, Record<string, string>>)),
    ]);

    const remotes = await Promise.all(
      remoteNames.map(async (name) => {
        const raw = dumped[name] ?? {};
        const type = raw.type || 'unknown';
        const { safeParams, configuredSecrets } = sanitizeRemoteConfig(raw);

        let about: {
          total?: number;
          used?: number;
          free?: number;
          trashed?: number;
          other?: number;
          supported: boolean;
        } | null = null;

        if (withAbout) {
          try {
            const info = await rclone.about(name);
            const total = info.total;
            const used = info.used;
            const free =
              info.free !== undefined
                ? info.free
                : total !== undefined && used !== undefined
                  ? Math.max(0, total - used)
                  : undefined;
            about = {
              total,
              used,
              free,
              trashed: info.trashed,
              other: info.other,
              supported: total !== undefined || used !== undefined || free !== undefined,
            };
          } catch {
            about = { supported: false };
          }
        }

        return {
          name,
          type,
          provider: safeParams.provider || type,
          safeParams,
          configuredSecrets,
          about,
        };
      })
    );

    return { remotes };
  });

  app.get('/api/remotes/:name/about', { preHandler: requireAuth }, async (request) => {
    const { name } = request.params as { name: string };
    try {
      const info = await rclone.about(name);
      const total = info.total;
      const used = info.used;
      const free =
        info.free !== undefined
          ? info.free
          : total !== undefined && used !== undefined
            ? Math.max(0, total - used)
            : undefined;
      return {
        supported: total !== undefined || used !== undefined || free !== undefined,
        total,
        used,
        free,
        trashed: info.trashed,
        other: info.other,
      };
    } catch (err) {
      if (err instanceof AppError && err.code === 'ABOUT_UNSUPPORTED') {
        return { supported: false };
      }
      throw err;
    }
  });

  app.post('/api/remotes', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = createRemoteSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Dados inválidos.',
        code: 'VALIDATION_ERROR',
      });
    }

    const { name, providerId, parameters } = parsed.data;
    const provider = getProviderById(providerId);
    if (!provider) {
      throw new AppError('Provedor desconhecido.', 400, 'UNKNOWN_PROVIDER');
    }

    const existing = await rclone.listRemotes();
    if (existing.includes(name)) {
      throw new AppError(`Já existe uma nuvem chamada "${name}".`, 409, 'REMOTE_EXISTS');
    }

    const cleanParams: Record<string, string> = {
      ...(provider.defaultParams ?? {}),
    };

    for (const [k, v] of Object.entries(parameters)) {
      const trimmed = v.trim();
      if (trimmed !== '') {
        cleanParams[k] = trimmed;
      }
    }

    validateOAuthTokenIfPresent(cleanParams);

    // Auto-discover OneDrive drive_id & drive_type via Microsoft Graph if omitted
    if (provider.rcloneType === 'onedrive' && !cleanParams.drive_id && cleanParams.token) {
      const discovered = await discoverOneDriveDrive(
        cleanParams.token,
        cleanParams.drive_type,
        cleanParams.region
      );
      cleanParams.drive_id = discovered.driveId;
      cleanParams.drive_type = discovered.driveType;
    }

    // Auto-detect pCloud US vs EU hostname so accounts in Europe don't hit error 2094
    if (provider.rcloneType === 'pcloud' && cleanParams.token) {
      cleanParams.hostname = await discoverPcloudHostname(cleanParams.token, cleanParams.hostname);
    }

    await rclone.createRemote(name, provider.rcloneType, cleanParams, true);

    return reply.code(201).send({
      ok: true,
      name,
      type: provider.rcloneType,
    });
  });

  app.put('/api/remotes/:name', { preHandler: requireAuth }, async (request, reply) => {
    const { name } = request.params as { name: string };
    const cleanName = normalizeRemoteName(name);
    const parsed = updateRemoteSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Dados inválidos.',
        code: 'VALIDATION_ERROR',
      });
    }

    // Do not overwrite secrets when frontend sends blank or masked placeholders
    const cleanParams: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed.data.parameters)) {
      const trimmed = v.trim();
      if (trimmed === '' || trimmed === MASKED_PLACEHOLDER) continue;
      cleanParams[k] = trimmed;
    }

    validateOAuthTokenIfPresent(cleanParams);

    // Auto-discover OneDrive drive_id or pCloud region hostname on update
    const existingCfg = await rclone.getRemoteConfig(cleanName).catch(() => ({} as Record<string, string>));
    if (existingCfg.type === 'onedrive' && !cleanParams.drive_id && !existingCfg.drive_id) {
      const tokenToUse = cleanParams.token || existingCfg.token;
      if (tokenToUse) {
        const discovered = await discoverOneDriveDrive(
          tokenToUse,
          cleanParams.drive_type || existingCfg.drive_type,
          cleanParams.region || existingCfg.region
        );
        cleanParams.drive_id = discovered.driveId;
        cleanParams.drive_type = discovered.driveType;
      }
    }

    if (existingCfg.type === 'pcloud') {
      const tokenToUse = cleanParams.token || existingCfg.token;
      if (tokenToUse) {
        cleanParams.hostname = await discoverPcloudHostname(
          tokenToUse,
          cleanParams.hostname || existingCfg.hostname
        );
      }
    }

    if (Object.keys(cleanParams).length > 0) {
      await rclone.updateRemote(cleanName, cleanParams, true);
    }

    return { ok: true, name: cleanName };
  });

  app.delete('/api/remotes/:name', { preHandler: requireAuth }, async (request) => {
    const { name } = request.params as { name: string };
    await rclone.deleteRemote(name);
    return { ok: true };
  });

  app.post('/api/remotes/:name/test', { preHandler: requireAuth }, async (request) => {
    const { name } = request.params as { name: string };
    const cleanName = normalizeRemoteName(name);
    const start = Date.now();
    try {
      // Auto-heal OneDrive (missing drive_id) or pCloud (wrong US/EU hostname) before testing
      const existingCfg = await rclone.getRemoteConfig(cleanName).catch(() => ({} as Record<string, string>));
      if (existingCfg.type === 'onedrive' && !existingCfg.drive_id && existingCfg.token) {
        const discovered = await discoverOneDriveDrive(
          existingCfg.token,
          existingCfg.drive_type,
          existingCfg.region
        );
        await rclone.updateRemote(
          cleanName,
          { drive_id: discovered.driveId, drive_type: discovered.driveType },
          true
        );
      } else if (existingCfg.type === 'pcloud' && existingCfg.token) {
        const correctHost = await discoverPcloudHostname(existingCfg.token, existingCfg.hostname);
        if (correctHost !== existingCfg.hostname) {
          await rclone.updateRemote(cleanName, { hostname: correctHost }, true);
        }
      }

      const items = await rclone.list(cleanName, '', { noModTime: true });
      const latencyMs = Date.now() - start;
      return {
        ok: true,
        latencyMs,
        rootItemsCount: items.length,
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const message = err instanceof Error ? err.message : 'Falha na conexão.';
      return {
        ok: false,
        latencyMs,
        error: message,
      };
    }
  });

  app.post('/api/remotes/oauth/url', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = oauthUrlSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Dados inválidos.',
        code: 'VALIDATION_ERROR',
      });
    }
    const url = buildCustomOAuthUrl(parsed.data);
    return { url };
  });

  app.post('/api/remotes/oauth/exchange', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = oauthExchangeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Dados inválidos.',
        code: 'VALIDATION_ERROR',
      });
    }
    const tokenJson = await exchangeCustomOAuthCode(parsed.data);
    return { token: tokenJson };
  });

  app.post('/api/remotes/import/preview', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = importConfSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Arquivo rclone.conf inválido.',
        code: 'VALIDATION_ERROR',
      });
    }

    const sections = parseRcloneConf(parsed.data.content);
    const existing = new Set(await rclone.listRemotes());

    return {
      remotes: sections.map((s) => ({
        name: s.name,
        type: s.type,
        exists: existing.has(s.name),
        paramCount: Object.keys(s.parameters).length,
      })),
    };
  });

  app.post('/api/remotes/import', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = importConfSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Arquivo rclone.conf inválido.',
        code: 'VALIDATION_ERROR',
      });
    }

    const sections = parseRcloneConf(parsed.data.content);
    if (sections.length === 0) {
      throw new AppError('Nenhuma nuvem válida encontrada no arquivo rclone.conf.', 400, 'EMPTY_CONF');
    }

    const existing = new Set(await rclone.listRemotes());
    const selectedSet = parsed.data.selectedNames ? new Set(parsed.data.selectedNames) : null;

    const imported: string[] = [];
    const skipped: string[] = [];
    const failed: Array<{ name: string; error: string }> = [];

    for (const sec of sections) {
      if (selectedSet && !selectedSet.has(sec.name)) continue;

      try {
        const cleanName = normalizeRemoteName(sec.name);
        if (existing.has(cleanName)) {
          if (!parsed.data.overwrite) {
            skipped.push(cleanName);
            continue;
          }
          await rclone.deleteRemote(cleanName);
        }
        // Pass obscure: false because passwords in rclone.conf are already obscured
        await rclone.createRemote(cleanName, sec.type, sec.parameters, false);
        imported.push(cleanName);
      } catch (err) {
        failed.push({
          name: sec.name,
          error: err instanceof Error ? err.message : 'Erro ao importar.',
        });
      }
    }

    return { imported, skipped, failed };
  });
}
