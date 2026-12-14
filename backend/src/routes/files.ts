import path from 'node:path';
import { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import {
  rclone,
  buildFsString,
  joinPath,
  normalizePath,
  normalizeRemoteName,
} from '../services/rcloneClient.js';
import { AppError } from '../utils/errors.js';

const mkdirSchema = z.object({
  remote: z.string().min(1),
  path: z.string().min(1),
});

const renameSchema = z.object({
  remote: z.string().min(1),
  path: z.string().min(1),
  newName: z
    .string()
    .min(1, 'Informe o novo nome.')
    .max(255)
    .refine((n) => !n.includes('/') && !n.includes('\\') && n !== '.' && n !== '..', 'Nome inválido.'),
  isDir: z.boolean().default(false),
});

const deleteSchema = z.object({
  remote: z.string().min(1),
  items: z
    .array(
      z.object({
        path: z.string().min(1),
        isDir: z.boolean(),
      })
    )
    .min(1),
});

const singleCopyMoveSchema = z.object({
  srcRemote: z.string().min(1),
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
    .min(1),
});

const publicLinkSchema = z.object({
  remote: z.string().min(1),
  path: z.string().min(1),
  expire: z.string().optional(),
});

export async function filesRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/files/list', { preHandler: requireAuth }, async (request) => {
    const query = request.query as { remote?: string; path?: string; recurse?: string };
    if (!query.remote) {
      throw new AppError('Parâmetro "remote" é obrigatório.', 400, 'MISSING_REMOTE');
    }
    const cleanRemote = normalizeRemoteName(query.remote);
    const cleanPath = normalizePath(query.path ?? '');
    const recurse = query.recurse === '1' || query.recurse === 'true';

    const list = await rclone.list(cleanRemote, cleanPath, { recurse });
    const items = list.map((item) => ({
      path: item.Path,
      name: item.Name,
      size: item.Size ?? 0,
      mimeType: item.MimeType || (item.IsDir ? 'inode/directory' : 'application/octet-stream'),
      modTime: item.ModTime,
      isDir: Boolean(item.IsDir),
      id: item.ID,
    }));

    return {
      remote: cleanRemote,
      path: cleanPath,
      items,
    };
  });

  app.get('/api/files/search', { preHandler: requireAuth }, async (request) => {
    const query = request.query as { remote?: string; path?: string; q?: string };
    if (!query.remote) {
      throw new AppError('Parâmetro "remote" é obrigatório.', 400, 'MISSING_REMOTE');
    }
    const q = (query.q ?? '').trim().toLowerCase();
    if (!q) {
      return { remote: query.remote, path: query.path ?? '', items: [] };
    }

    const cleanRemote = normalizeRemoteName(query.remote);
    const cleanPath = normalizePath(query.path ?? '');
    const list = await rclone.list(cleanRemote, cleanPath, { recurse: true });

    const items = list
      .filter((item) => item.Name.toLowerCase().includes(q) || item.Path.toLowerCase().includes(q))
      .slice(0, 300)
      .map((item) => ({
        path: cleanPath ? joinPath(cleanPath, item.Path) : item.Path,
        name: item.Name,
        size: item.Size ?? 0,
        mimeType: item.MimeType || (item.IsDir ? 'inode/directory' : 'application/octet-stream'),
        modTime: item.ModTime,
        isDir: Boolean(item.IsDir),
        id: item.ID,
      }));

    return { remote: cleanRemote, path: cleanPath, items };
  });

  app.post('/api/files/mkdir', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = mkdirSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Dados inválidos.', code: 'VALIDATION_ERROR' });
    }
    await rclone.mkdir(parsed.data.remote, parsed.data.path);
    return reply.code(201).send({ ok: true });
  });

  app.post('/api/files/rename', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = renameSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Dados inválidos.',
        code: 'VALIDATION_ERROR',
      });
    }

    const { remote, isDir } = parsed.data;
    const cleanRemote = normalizeRemoteName(remote);
    const oldPath = normalizePath(parsed.data.path);
    const parent = path.posix.dirname(oldPath);
    const newPath = parent === '.' ? parsed.data.newName : `${parent}/${parsed.data.newName}`;

    if (oldPath === newPath) {
      return { ok: true, newPath };
    }

    if (isDir) {
      // Rename directory using sync/move with deleteEmptySrcDirs and wait for completion
      const srcFs = buildFsString(cleanRemote, oldPath);
      const dstFs = buildFsString(cleanRemote, newPath);
      const { jobid } = await rclone.syncStart('move', srcFs, dstFs, {
        group: `rename-${Date.now()}`,
        deleteEmptySrcDirs: true,
        createEmptySrcDirs: true,
      });
      const deadline = Date.now() + 60_000;
      while (Date.now() < deadline) {
        const st = await rclone.jobStatus(jobid);
        if (st.finished) {
          if (!st.success) {
            throw new AppError(st.error || 'Falha ao renomear pasta.', 500, 'RENAME_FAILED');
          }
          break;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      // Ensure original empty dir is removed if provider left it behind
      await rclone.purgeDir(cleanRemote, oldPath).catch(() => undefined);
    } else {
      await rclone.moveFile(cleanRemote, oldPath, cleanRemote, newPath);
    }

    return { ok: true, newPath };
  });

  app.post('/api/files/copy', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = singleCopyMoveSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Dados inválidos.', code: 'VALIDATION_ERROR' });
    }
    const { srcRemote, dstRemote, dstPath, items } = parsed.data;

    for (const item of items) {
      const target = joinPath(dstPath, item.name);
      if (item.isDir) {
        const srcFs = buildFsString(srcRemote, item.path);
        const dstFs = buildFsString(dstRemote, target);
        await rclone.call('sync/copy', { srcFs, dstFs, createEmptySrcDirs: true });
      } else {
        await rclone.copyFile(srcRemote, item.path, dstRemote, target);
      }
    }
    return { ok: true };
  });

  app.post('/api/files/move', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = singleCopyMoveSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Dados inválidos.', code: 'VALIDATION_ERROR' });
    }
    const { srcRemote, dstRemote, dstPath, items } = parsed.data;

    for (const item of items) {
      const target = joinPath(dstPath, item.name);
      if (item.isDir) {
        const srcFs = buildFsString(srcRemote, item.path);
        const dstFs = buildFsString(dstRemote, target);
        await rclone.call('sync/move', { srcFs, dstFs, deleteEmptySrcDirs: true, createEmptySrcDirs: true });
        await rclone.purgeDir(srcRemote, item.path).catch(() => undefined);
      } else {
        await rclone.moveFile(srcRemote, item.path, dstRemote, target);
      }
    }
    return { ok: true };
  });

  app.post('/api/files/delete', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = deleteSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Dados inválidos.', code: 'VALIDATION_ERROR' });
    }

    const { remote, items } = parsed.data;
    for (const item of items) {
      if (item.isDir) {
        await rclone.purgeDir(remote, item.path);
      } else {
        await rclone.deleteFile(remote, item.path);
      }
    }
    return { ok: true, deletedCount: items.length };
  });

  app.post('/api/files/publiclink', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = publicLinkSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Dados inválidos.', code: 'VALIDATION_ERROR' });
    }
    const url = await rclone.publicLink(parsed.data.remote, parsed.data.path, parsed.data.expire);
    return { url };
  });

  app.post('/api/files/upload', { preHandler: requireAuth }, async (request) => {
    const query = request.query as { remote?: string; path?: string };
    if (!query.remote) {
      throw new AppError('Parâmetro "remote" é obrigatório.', 400, 'MISSING_REMOTE');
    }
    const cleanRemote = normalizeRemoteName(query.remote);
    const cleanPath = normalizePath(query.path ?? '');

    const parts = request.parts();
    const uploaded: string[] = [];

    for await (const part of parts) {
      if (part.type === 'file') {
        const safeFilename = path.posix.basename(part.filename || 'upload.bin');
        await rclone.uploadFile(cleanRemote, cleanPath, safeFilename, part.file, part.mimetype);
        uploaded.push(safeFilename);
      }
    }

    if (uploaded.length === 0) {
      throw new AppError('Nenhum arquivo enviado.', 400, 'NO_FILES');
    }

    return { ok: true, uploaded };
  });

  app.get('/api/files/content', { preHandler: requireAuth }, async (request, reply) => {
    const query = request.query as { remote?: string; path?: string; download?: string };
    if (!query.remote || !query.path) {
      throw new AppError('Parâmetros "remote" e "path" são obrigatórios.', 400, 'MISSING_PARAMS');
    }

    const rangeHeader = request.headers.range;
    const upstream = await rclone.serveFile(query.remote, query.path, rangeHeader);

    const filename = path.posix.basename(normalizePath(query.path));
    const encodedFilename = encodeURIComponent(filename);
    const isDownload = query.download === '1' || query.download === 'true';

    reply.code(upstream.status);
    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    reply.header('Content-Type', contentType);
    reply.header(
      'Content-Disposition',
      `${isDownload ? 'attachment' : 'inline'}; filename="${filename.replace(/"/g, '')}"; filename*=UTF-8''${encodedFilename}`
    );
    reply.header('Cache-Control', 'private, no-store');

    const passthroughHeaders = ['content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified'];
    for (const h of passthroughHeaders) {
      const val = upstream.headers.get(h);
      if (val) reply.header(h, val);
    }

    if (!upstream.body) {
      return reply.send();
    }

    const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
    return reply.send(nodeStream);
  });
}
