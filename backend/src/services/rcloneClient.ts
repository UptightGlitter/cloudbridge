import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { config } from '../config.js';
import { translateRcloneError, AppError } from '../utils/errors.js';

export interface RcloneListItem {
  Path: string;
  Name: string;
  Size: number;
  MimeType: string;
  ModTime: string;
  IsDir: boolean;
  ID?: string;
}

export interface RcloneAboutResponse {
  total?: number;
  used?: number;
  trashed?: number;
  other?: number;
  free?: number;
  objects?: number;
}

export interface RcloneTransferringItem {
  bytes: number;
  eta: number | null;
  name: string;
  percentage: number;
  size: number;
  speed: number;
  speedAvg: number;
}

export interface RcloneCoreStats {
  bytes: number;
  checks: number;
  deletedDirs: number;
  deletes: number;
  elapsedTime: number;
  errors: number;
  eta: number | null;
  fatalError: boolean;
  lastError?: string;
  renames: number;
  retryError: boolean;
  speed: number;
  totalBytes: number;
  totalChecks: number;
  totalTransfers: number;
  transferTime: number;
  transfers: number;
  transferring?: RcloneTransferringItem[];
}

export interface RcloneJobStatus {
  id: number;
  group?: string;
  startTime?: string;
  endTime?: string;
  duration?: number;
  finished: boolean;
  success: boolean;
  error?: string;
  output?: Record<string, unknown>;
}

export interface RcloneTransferConfig {
  Transfers?: number;
  Checkers?: number;
  BufferSize?: number;
  MultiThreadStreams?: number;
  MultiThreadCutoff?: number;
  OrderBy?: string;
  Timeout?: number;
  ConnectTimeout?: number;
  LowLevelRetries?: number;
  UseListR?: boolean;
  BwLimit?: string;
  CheckSum?: boolean;
  IgnoreExisting?: boolean;
  DryRun?: boolean;
  DeleteMode?: number;
}

export interface RcloneTransferFilter {
  IncludeRule?: string[];
  ExcludeRule?: string[];
  FilterRule?: string[];
}

function getAuthHeader(): string {
  const credentials = Buffer.from(`${config.rcloneRcUser}:${config.rcloneRcPass}`).toString('base64');
  return `Basic ${credentials}`;
}

export function normalizeRemoteName(remote: string): string {
  const clean = remote.trim().replace(/:+$/, '');
  if (!clean || !/^[a-zA-Z0-9._-]+$/.test(clean)) {
    throw new AppError('Nome de nuvem inválido.', 400, 'INVALID_REMOTE_NAME');
  }
  return clean;
}

export function normalizePath(p = ''): string {
  const cleaned = p
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  const segments = cleaned.split('/').filter((s) => s.length > 0 && s !== '.');
  if (segments.some((s) => s === '..')) {
    throw new AppError('Caminho inválido.', 400, 'INVALID_PATH');
  }
  return segments.join('/');
}

export function buildFsString(remote: string, subPath = ''): string {
  const cleanRemote = normalizeRemoteName(remote);
  const cleanPath = normalizePath(subPath);
  return cleanPath ? `${cleanRemote}:${cleanPath}` : `${cleanRemote}:`;
}

export function joinPath(base: string, name: string): string {
  const cleanBase = normalizePath(base);
  const cleanName = normalizePath(name);
  if (!cleanBase) return cleanName;
  if (!cleanName) return cleanBase;
  return `${cleanBase}/${cleanName}`;
}

export function escapeRcloneGlob(literal: string): string {
  return literal.replace(/([\\*?[\]{}])/g, '\\$1');
}

export class RcloneClient {
  private readonly baseUrl: string;
  private readonly authHeader: string;

  constructor() {
    this.baseUrl = config.rcloneRcUrl;
    this.authHeader = getAuthHeader();
  }

  async call<T = Record<string, unknown>>(
    endpoint: string,
    payload: Record<string, unknown> = {},
    timeoutMs = 60_000
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}/${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: this.authHeader,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const text = await response.text();
      let json: Record<string, unknown> = {};
      if (text) {
        try {
          json = JSON.parse(text) as Record<string, unknown>;
        } catch {
          if (!response.ok) {
            throw translateRcloneError(text, response.status);
          }
        }
      }

      if (!response.ok) {
        const errMsg = typeof json.error === 'string' ? json.error : text || `HTTP ${response.status}`;
        throw translateRcloneError(errMsg, response.status);
      }

      return json as T;
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new AppError('Tempo limite excedido ao comunicar com a nuvem.', 504, 'RCLONE_TIMEOUT');
      }
      const message = err instanceof Error ? err.message : String(err);
      throw translateRcloneError(message, 503);
    } finally {
      clearTimeout(timer);
    }
  }

  // --- Core & Health ---

  async ping(): Promise<boolean> {
    try {
      await this.call('rc/noop', {}, 5_000);
      return true;
    } catch {
      return false;
    }
  }

  async version(): Promise<{ version: string; os: string; arch: string; goVersion: string }> {
    return this.call('core/version', {}, 10_000);
  }

  async coreStats(group?: string): Promise<RcloneCoreStats> {
    const body: Record<string, unknown> = {};
    if (group) body.group = group;
    return this.call<RcloneCoreStats>('core/stats', body, 15_000);
  }

  async deleteStats(group: string): Promise<void> {
    try {
      await this.call('core/stats-delete', { group }, 10_000);
    } catch {
      // Ignore if group already cleaned
    }
  }

  async clearFsCache(): Promise<void> {
    try {
      await this.call('fscache/clear', {}, 10_000);
    } catch {
      // Ignore on older versions or transient issues
    }
  }

  async setGlobalOptions(mainOpts: Partial<RcloneTransferConfig>): Promise<void> {
    await this.call('options/set', { main: mainOpts }, 10_000);
  }

  // --- Config / Remotes ---

  async listRemotes(): Promise<string[]> {
    const res = await this.call<{ remotes?: string[] }>('config/listremotes');
    return res.remotes ?? [];
  }

  async dumpConfig(): Promise<Record<string, Record<string, string>>> {
    return this.call<Record<string, Record<string, string>>>('config/dump');
  }

  async getRemoteConfig(name: string): Promise<Record<string, string>> {
    const clean = normalizeRemoteName(name);
    return this.call<Record<string, string>>('config/get', { name: clean });
  }

  async createRemote(
    name: string,
    type: string,
    parameters: Record<string, string>,
    obscure = true
  ): Promise<void> {
    const clean = normalizeRemoteName(name);
    await this.call('config/create', {
      name: clean,
      type,
      parameters,
      opt: {
        nonInteractive: true,
        obscure,
      },
    });
    await this.clearFsCache();
  }

  async updateRemote(
    name: string,
    parameters: Record<string, string>,
    obscure = true
  ): Promise<void> {
    const clean = normalizeRemoteName(name);
    await this.call('config/update', {
      name: clean,
      parameters,
      opt: {
        nonInteractive: true,
        obscure,
      },
    });
    await this.clearFsCache();
  }

  async deleteRemote(name: string): Promise<void> {
    const clean = normalizeRemoteName(name);
    await this.call('config/delete', { name: clean });
    await this.clearFsCache();
  }

  // --- Operations ---

  async list(
    remote: string,
    subPath = '',
    opt: { recurse?: boolean; dirsOnly?: boolean; filesOnly?: boolean; noModTime?: boolean } = {}
  ): Promise<RcloneListItem[]> {
    const res = await this.call<{ list?: RcloneListItem[] }>('operations/list', {
      fs: `${normalizeRemoteName(remote)}:`,
      remote: normalizePath(subPath),
      opt,
    });
    return res.list ?? [];
  }

  async stat(remote: string, subPath: string): Promise<RcloneListItem | null> {
    const res = await this.call<{ item?: RcloneListItem | null }>('operations/stat', {
      fs: `${normalizeRemoteName(remote)}:`,
      remote: normalizePath(subPath),
    });
    return res.item ?? null;
  }

  async about(remote: string): Promise<RcloneAboutResponse> {
    return this.call<RcloneAboutResponse>(
      'operations/about',
      {
        fs: `${normalizeRemoteName(remote)}:`,
      },
      20_000
    );
  }

  async mkdir(remote: string, subPath: string): Promise<void> {
    await this.call('operations/mkdir', {
      fs: `${normalizeRemoteName(remote)}:`,
      remote: normalizePath(subPath),
    });
  }

  async copyFile(
    srcRemote: string,
    srcPath: string,
    dstRemote: string,
    dstPath: string,
    asyncOpts?: { _async?: boolean; _group?: string; _config?: RcloneTransferConfig }
  ): Promise<{ jobid?: number }> {
    return this.call('operations/copyfile', {
      srcFs: `${normalizeRemoteName(srcRemote)}:`,
      srcRemote: normalizePath(srcPath),
      dstFs: `${normalizeRemoteName(dstRemote)}:`,
      dstRemote: normalizePath(dstPath),
      ...asyncOpts,
    });
  }

  async moveFile(
    srcRemote: string,
    srcPath: string,
    dstRemote: string,
    dstPath: string,
    asyncOpts?: { _async?: boolean; _group?: string; _config?: RcloneTransferConfig }
  ): Promise<{ jobid?: number }> {
    return this.call('operations/movefile', {
      srcFs: `${normalizeRemoteName(srcRemote)}:`,
      srcRemote: normalizePath(srcPath),
      dstFs: `${normalizeRemoteName(dstRemote)}:`,
      dstRemote: normalizePath(dstPath),
      ...asyncOpts,
    });
  }

  async deleteFile(remote: string, subPath: string): Promise<void> {
    await this.call('operations/deletefile', {
      fs: `${normalizeRemoteName(remote)}:`,
      remote: normalizePath(subPath),
    });
  }

  async purgeDir(remote: string, subPath: string): Promise<void> {
    await this.call('operations/purge', {
      fs: `${normalizeRemoteName(remote)}:`,
      remote: normalizePath(subPath),
    });
  }

  async publicLink(remote: string, subPath: string, expire?: string): Promise<string> {
    const payload: Record<string, unknown> = {
      fs: `${normalizeRemoteName(remote)}:`,
      remote: normalizePath(subPath),
    };
    if (expire) payload.expire = expire;
    const res = await this.call<{ url?: string }>('operations/publiclink', payload);
    if (!res.url) {
      throw new AppError('O provedor não retornou um link público.', 400, 'PUBLIC_LINK_EMPTY');
    }
    return res.url;
  }

  /**
   * Pipes an uploaded file stream directly into rclone RC `operations/uploadfile`
   * using chunked multipart streaming with ZERO full-file RAM buffering in Node.js.
   */
  async uploadFile(
    remote: string,
    dirPath: string,
    filename: string,
    fileBufferOrStream: Buffer | Readable,
    contentType = 'application/octet-stream'
  ): Promise<void> {
    const fsParam = encodeURIComponent(`${normalizeRemoteName(remote)}:`);
    const remoteParam = encodeURIComponent(normalizePath(dirPath));
    const url = `${this.baseUrl}/operations/uploadfile?fs=${fsParam}&remote=${remoteParam}`;

    const boundary = `----CloudBridgeBoundary${crypto.randomBytes(12).toString('hex')}`;
    const safeHeaderFilename = filename.replace(/[\r\n"]/g, '_');
    const safeContentType = (contentType || 'application/octet-stream').replace(/[\r\n]/g, '');

    const preamble = Buffer.from(
      `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="file"; filename="${safeHeaderFilename}"\r\n` +
        `Content-Type: ${safeContentType}\r\n\r\n`,
      'utf8'
    );
    const epilogue = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');

    async function* multipartChunks(): AsyncGenerator<Buffer> {
      yield preamble;
      if (Buffer.isBuffer(fileBufferOrStream)) {
        yield fileBufferOrStream;
      } else {
        for await (const chunk of fileBufferOrStream) {
          yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        }
      }
      yield epilogue;
    }

    const webBody = Readable.toWeb(Readable.from(multipartChunks())) as unknown as BodyInit;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: this.authHeader,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body: webBody,
      duplex: 'half',
    } as RequestInit);

    if (!response.ok) {
      const text = await response.text();
      let msg = text;
      try {
        const parsed = JSON.parse(text) as { error?: string };
        if (parsed.error) msg = parsed.error;
      } catch {
        // keep text
      }
      throw translateRcloneError(msg, response.status);
    }
  }

  /**
   * Fetches file content from rclone rcd's built-in `--rc-serve` HTTP server,
   * supporting HTTP Range requests for video/audio streaming and zero-RAM-buffering downloads.
   */
  async serveFile(
    remote: string,
    filePath: string,
    rangeHeader?: string
  ): Promise<Response> {
    const cleanRemote = normalizeRemoteName(remote);
    const cleanPath = normalizePath(filePath);
    const encodedPath = cleanPath
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');

    const fsSegment = encodeURIComponent(`${cleanRemote}:`);
    const url = `${this.baseUrl}/[${fsSegment}]/${encodedPath}`;

    const headers: Record<string, string> = {
      Authorization: this.authHeader,
    };
    if (rangeHeader) {
      headers.Range = rangeHeader;
    }

    const response = await fetch(url, {
      method: 'GET',
      headers,
    });

    if (!response.ok && response.status !== 206) {
      const text = await response.text().catch(() => '');
      throw translateRcloneError(text || `HTTP ${response.status}`, response.status);
    }

    return response;
  }

  // --- Sync / Bulk Transfers ---

  async syncStart(
    operation: 'copy' | 'move' | 'sync',
    srcFs: string,
    dstFs: string,
    opts: {
      group: string;
      config?: RcloneTransferConfig;
      filter?: RcloneTransferFilter;
      deleteEmptySrcDirs?: boolean;
      createEmptySrcDirs?: boolean;
    }
  ): Promise<{ jobid: number }> {
    const payload: Record<string, unknown> = {
      srcFs,
      dstFs,
      _async: true,
      _group: opts.group,
    };
    if (opts.config && Object.keys(opts.config).length > 0) {
      payload._config = opts.config;
    }
    if (
      opts.filter &&
      ((opts.filter.IncludeRule?.length ?? 0) > 0 ||
        (opts.filter.ExcludeRule?.length ?? 0) > 0 ||
        (opts.filter.FilterRule?.length ?? 0) > 0)
    ) {
      payload._filter = opts.filter;
    }
    if (operation === 'move' && opts.deleteEmptySrcDirs) {
      payload.deleteEmptySrcDirs = true;
    }
    if (opts.createEmptySrcDirs) {
      payload.createEmptySrcDirs = true;
    }

    return this.call<{ jobid: number }>(`sync/${operation}`, payload);
  }

  // --- Jobs ---

  async jobStatus(jobid: number): Promise<RcloneJobStatus> {
    return this.call<RcloneJobStatus>('job/status', { jobid }, 15_000);
  }

  async jobList(): Promise<{ jobids: number[]; runningIds?: number[]; finishedIds?: number[] }> {
    return this.call('job/list', {}, 15_000);
  }

  async stopJob(jobid: number): Promise<void> {
    await this.call('job/stop', { jobid }, 15_000);
  }

  async stopGroup(group: string): Promise<void> {
    await this.call('job/stopgroup', { group }, 15_000);
  }
}

export const rclone = new RcloneClient();
