import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { jobManager, type SseEvent } from '../services/jobManager.js';
import { AppError } from '../utils/errors.js';

const transferOptionsSchema = z
  .object({
    profile: z.enum(['auto', 'safe', 'balanced', 'turbo', 'custom']).optional(),
    transfers: z.coerce.number().int().min(1).max(64).optional(),
    checkers: z.coerce.number().int().min(1).max(64).optional(),
    bufferSizeMb: z.coerce.number().int().min(4).max(512).optional(),
    multiThreadStreams: z.coerce.number().int().min(0).max(32).optional(),
    orderBy: z.string().max(64).optional(),
    retries: z.coerce.number().int().min(1).max(20).optional(),
    fastList: z.boolean().optional(),
    bwlimit: z.string().max(32).optional(),
    include: z.array(z.string().max(200)).max(50).optional(),
    exclude: z.array(z.string().max(200)).max(50).optional(),
    ignoreExisting: z.boolean().optional(),
    checksum: z.boolean().optional(),
  })
  .optional();

const createJobSchema = z.object({
  mode: z.enum(['copy', 'move', 'sync', 'mirror']),
  srcRemote: z.string().min(1),
  srcPath: z.string().default(''),
  dstRemote: z.string().min(1),
  dstPath: z.string().default(''),
  items: z
    .array(
      z.object({
        path: z.string().min(1),
        name: z.string().min(1),
        isDir: z.boolean(),
      })
    )
    .optional(),
  options: transferOptionsSchema,
});

const dryRunSchema = z.object({
  mode: z.enum(['copy', 'move', 'sync', 'mirror']),
  srcRemote: z.string().min(1),
  srcPath: z.string().default(''),
  dstRemote: z.string().min(1),
  dstPath: z.string().default(''),
  options: transferOptionsSchema,
});

export async function jobsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/jobs', { preHandler: requireAuth }, async (request) => {
    const query = request.query as { status?: string; limit?: string };
    const limit = Math.min(250, Math.max(1, Number(query.limit) || 100));
    const jobs = jobManager.listJobs(query.status, limit);
    return { jobs };
  });

  app.get('/api/jobs/:id', { preHandler: requireAuth }, async (request) => {
    const { id } = request.params as { id: string };
    const job = jobManager.getJob(id);
    if (!job) {
      throw new AppError('Tarefa não encontrada.', 404, 'JOB_NOT_FOUND');
    }
    return { job };
  });

  app.post('/api/jobs', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = createJobSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Dados inválidos para a transferência.',
        code: 'VALIDATION_ERROR',
      });
    }
    const job = jobManager.createJob(parsed.data);
    return reply.code(201).send({ job });
  });

  app.post('/api/jobs/dry-run', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = dryRunSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Dados inválidos para simulação.',
        code: 'VALIDATION_ERROR',
      });
    }
    const result = await jobManager.simulateTransfer(parsed.data);
    return { result };
  });

  app.post('/api/jobs/:id/cancel', { preHandler: requireAuth }, async (request) => {
    const { id } = request.params as { id: string };
    const job = await jobManager.cancelJob(id);
    return { job };
  });

  app.post('/api/jobs/:id/retry', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = jobManager.retryJob(id);
    return reply.code(201).send({ job });
  });

  app.delete('/api/jobs/:id', { preHandler: requireAuth }, async (request) => {
    const { id } = request.params as { id: string };
    jobManager.deleteJob(id);
    return { ok: true };
  });

  app.delete('/api/jobs', { preHandler: requireAuth }, async () => {
    const deleted = jobManager.clearFinishedJobs();
    return { ok: true, deleted };
  });

  /**
   * Server-Sent Events (SSE) endpoint for real-time job progress, speed, ETA,
   * and completion/failure toast notifications.
   */
  app.get('/api/events', { preHandler: requireAuth }, async (request, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const writeEvent = (event: SseEvent) => {
      if (res.writableEnded) return;
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`);
    };

    // Send initial snapshot of recent jobs immediately upon connect
    const initialJobs = jobManager.listJobs('all', 50);
    res.write(`event: snapshot\ndata: ${JSON.stringify({ jobs: initialJobs })}\n\n`);

    const unsubscribe = jobManager.subscribe(writeEvent);
    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(`: heartbeat ${Date.now()}\n\n`);
      }
    }, 20_000);

    request.raw.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      if (!res.writableEnded) {
        res.end();
      }
    });
  });
}
