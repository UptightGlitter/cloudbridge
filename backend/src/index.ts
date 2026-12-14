import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';

import { config } from './config.js';
import { initDatabase } from './db/database.js';
import { cleanupExpiredSessions } from './services/authService.js';
import { jobManager } from './services/jobManager.js';
import { tuneRcloneDaemonAndRemotes } from './services/remoteTuner.js';
import { schedulerService } from './services/schedulerService.js';
import { authRoutes } from './routes/auth.js';
import { remotesRoutes } from './routes/remotes.js';
import { filesRoutes } from './routes/files.js';
import { jobsRoutes } from './routes/jobs.js';
import { schedulesRoutes } from './routes/schedules.js';
import { settingsRoutes } from './routes/settings.js';
import { AppError, sanitizeErrorString } from './utils/errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const NO_CACHE_BASENAMES = new Set([
  'index.html',
  'sw.js',
  'sw-cleanup.js',
  'registerSW.js',
  'manifest.webmanifest',
]);

function isNoCachePwaFile(baseName: string): boolean {
  return NO_CACHE_BASENAMES.has(baseName) || /^workbox-[\w.-]+\.js$/.test(baseName);
}

async function buildServer() {
  const app = Fastify({
    trustProxy: config.trustProxy,
    bodyLimit: 10 * 1024 * 1024,
    logger: {
      level: config.nodeEnv === 'development' ? 'debug' : 'info',
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'res.headers["set-cookie"]',
          '*.password',
          '*.currentPassword',
          '*.newPassword',
          '*.token',
          '*.access_token',
          '*.pass',
          '*.client_secret',
          '*.clientSecret',
          '*.secret_access_key',
          '*.key',
          '*.key_pem',
          'req.body.parameters.access_token',
          'req.body.parameters.token',
          'req.body.parameters.pass',
          'req.body.parameters.secret_access_key',
          'req.body.parameters.2fa',
          '*.2fa',
        ],
        censor: '[REDACTED]',
      },
    },
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        objectSrc: ["'self'", 'blob:'],
        frameSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
        manifestSrc: ["'self'"],
        workerSrc: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  });

  if (config.corsOrigin) {
    await app.register(cors, {
      origin: config.corsOrigin.split(',').map((o) => o.trim()),
      credentials: true,
    });
  }

  await app.register(cookie, {
    secret: config.sessionSecret,
  });

  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    allowList: (req) => req.url.startsWith('/api/events') || req.url.startsWith('/api/system/health'),
  });

  await app.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024 * 1024, // 10 GB max per file
      files: 100,
    },
  });

  // Register API routes
  await app.register(authRoutes);
  await app.register(remotesRoutes);
  await app.register(filesRoutes);
  await app.register(jobsRoutes);
  await app.register(schedulesRoutes);
  await app.register(settingsRoutes);

  // Global safe error handler
  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.statusCode).send({
        error: err.message,
        code: err.code,
        ...(err.details ? { details: err.details } : {}),
      });
    }

    const statusCode =
      typeof (err as { statusCode?: number }).statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 500;

    if (statusCode === 429) {
      return reply.code(429).send({
        error: 'Muitas requisições. Aguarde alguns segundos e tente novamente.',
        code: 'RATE_LIMITED',
      });
    }

    const message =
      statusCode >= 500
        ? 'Erro interno no servidor.'
        : sanitizeErrorString(err instanceof Error ? err.message : 'Requisição inválida.');

    if (statusCode >= 500) {
      app.log.error({ err: sanitizeErrorString(String(err)) }, 'Unhandled server error');
    }

    return reply.code(statusCode).send({
      error: message,
      code: 'SERVER_ERROR',
    });
  });

  // Serve built React frontend in production / Docker
  const candidateStaticDirs = [
    config.staticDir,
    path.resolve(__dirname, '../public'),
    path.resolve(__dirname, '../../frontend/dist'),
  ].filter((p): p is string => Boolean(p));

  const staticDir = candidateStaticDirs.find((dir) => fs.existsSync(path.join(dir, 'index.html')));

  if (staticDir) {
    await app.register(fastifyStatic, {
      root: staticDir,
      prefix: '/',
      wildcard: false,
      cacheControl: false,
      setHeaders: (res, filePath) => {
        const rel = path.relative(staticDir, filePath).replace(/\\/g, '/');
        const base = path.basename(filePath);
        if (isNoCachePwaFile(base)) {
          res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
        } else if (rel.startsWith('assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }
      },
    });

    app.setNotFoundHandler((request, reply) => {
      const urlPath = request.url.split('?')[0] || '/';

      if (urlPath === '/api' || urlPath.startsWith('/api/')) {
        return reply.code(404).send({ error: 'Endpoint não encontrado.', code: 'NOT_FOUND' });
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return reply.code(404).type('text/plain; charset=utf-8').send('Not Found');
      }

      const baseName = path.posix.basename(urlPath);
      const hasExtension = path.posix.extname(urlPath) !== '';
      if (urlPath.startsWith('/assets/') || isNoCachePwaFile(baseName) || hasExtension) {
        return reply
          .code(404)
          .header('Cache-Control', 'no-store')
          .type('text/plain; charset=utf-8')
          .send('Not Found');
      }

      const accept = request.headers.accept || '';
      if (!accept.includes('text/html')) {
        return reply.code(404).type('text/plain; charset=utf-8').send('Not Found');
      }

      return reply
        .header('Cache-Control', 'no-cache, max-age=0, must-revalidate')
        .sendFile('index.html');
    });
  }

  return app;
}

async function main() {
  initDatabase();
  cleanupExpiredSessions();

  const app = await buildServer();

  jobManager.start();
  schedulerService.start();
  void tuneRcloneDaemonAndRemotes(app.log);

  const sessionCleanupTimer = setInterval(cleanupExpiredSessions, 60 * 60 * 1000);

  if (config.usingDefaultPassword) {
    app.log.warn(
      'AVISO DE SEGURANÇA: ADMIN_PASSWORD está usando o valor padrão. Altere-a imediatamente nas variáveis de ambiente ou na tela de Configurações.'
    );
  }

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down CloudBridge...');
    clearInterval(sessionCleanupTimer);
    schedulerService.stop();
    jobManager.stop();
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ port: config.port, host: config.host });
  app.log.info(`CloudBridge listening on http://${config.host}:${config.port}`);
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
