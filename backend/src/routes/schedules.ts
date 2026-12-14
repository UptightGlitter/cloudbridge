import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { previewCron, schedulerService } from '../services/schedulerService.js';

const transferOptionsSchema = z
  .object({
    transfers: z.coerce.number().int().min(1).max(64).optional(),
    checkers: z.coerce.number().int().min(1).max(64).optional(),
    bufferSizeMb: z.coerce.number().int().min(4).max(512).optional(),
    multiThreadStreams: z.coerce.number().int().min(0).max(32).optional(),
    fastList: z.boolean().optional(),
    bwlimit: z.string().max(32).optional(),
    include: z.array(z.string().max(200)).max(50).optional(),
    exclude: z.array(z.string().max(200)).max(50).optional(),
    ignoreExisting: z.boolean().optional(),
    checksum: z.boolean().optional(),
  })
  .optional();

const createScheduleSchema = z.object({
  name: z.string().min(1, 'Informe um nome para o agendamento.').max(120),
  enabled: z.boolean().optional(),
  cronExpression: z.string().min(5, 'Informe uma expressão cron válida.').max(100),
  timezone: z.string().max(64).optional(),
  frequencyType: z.enum(['daily', 'weekly', 'custom']).optional(),
  frequencyConfig: z.record(z.unknown()).optional(),
  mode: z.enum(['copy', 'move', 'sync', 'mirror']),
  srcRemote: z.string().min(1),
  srcPath: z.string().default(''),
  dstRemote: z.string().min(1),
  dstPath: z.string().default(''),
  options: transferOptionsSchema,
});

const updateScheduleSchema = createScheduleSchema.partial();

const previewCronSchema = z.object({
  cronExpression: z.string().min(1),
  timezone: z.string().optional(),
});

export async function schedulesRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/schedules', { preHandler: requireAuth }, async () => {
    return { schedules: schedulerService.listSchedules() };
  });

  app.post('/api/schedules', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = createScheduleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Dados inválidos.',
        code: 'VALIDATION_ERROR',
      });
    }
    const schedule = schedulerService.createSchedule(parsed.data);
    return reply.code(201).send({ schedule });
  });

  app.put('/api/schedules/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = updateScheduleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Dados inválidos.',
        code: 'VALIDATION_ERROR',
      });
    }
    const schedule = schedulerService.updateSchedule(id, parsed.data);
    return { schedule };
  });

  app.delete('/api/schedules/:id', { preHandler: requireAuth }, async (request) => {
    const { id } = request.params as { id: string };
    schedulerService.deleteSchedule(id);
    return { ok: true };
  });

  app.post('/api/schedules/:id/run', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const job = schedulerService.triggerSchedule(id);
    return reply.code(201).send({ job });
  });

  app.get('/api/schedules/:id/runs', { preHandler: requireAuth }, async (request) => {
    const { id } = request.params as { id: string };
    const runs = schedulerService.listRuns(id);
    return { runs };
  });

  app.post('/api/schedules/preview-cron', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = previewCronSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Expressão cron obrigatória.', code: 'VALIDATION_ERROR' });
    }
    const nextRuns = previewCron(parsed.data.cronExpression, parsed.data.timezone, 5);
    return { nextRuns };
  });
}
