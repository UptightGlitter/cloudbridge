import type {
  AppSettings,
  AuthProvidersInfo,
  AuthUser,
  DryRunResult,
  FileItem,
  ProviderDefinition,
  RemoteAbout,
  RemoteInfo,
  Schedule,
  ScheduleRun,
  SessionInfo,
  SystemInfo,
  TransferItemRef,
  TransferJob,
  TransferMode,
  TransferOptions,
} from '../types';
import { networkMonitor } from './networkMonitor';
import {
  invalidateFolderCache,
  invalidateRemoteCache,
  setCachedListing,
  setCachedProviders,
  setCachedRemotes,
} from './offlineCache';
import { getParentPath } from './utils';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, status: number, code = 'API_ERROR', details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  get isNetworkError(): boolean {
    return (
      this.status === 0 ||
      this.code === 'NETWORK_ERROR' ||
      this.status === 502 ||
      this.status === 503 ||
      this.status === 504
    );
  }
}

export function isNetworkFailure(err: unknown): boolean {
  if (err instanceof ApiError) return err.isNetworkError;
  if (err instanceof TypeError) return true;
  return false;
}

async function request<T>(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<T> {
  const { timeoutMs, ...fetchInit } = init;
  const headers: Record<string, string> = {
    ...(fetchInit.headers as Record<string, string> | undefined),
  };
  if (fetchInit.body && !(fetchInit.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  let controller: AbortController | undefined;
  let timer: number | undefined;
  if (timeoutMs && !fetchInit.signal && typeof window !== 'undefined') {
    controller = new AbortController();
    timer = window.setTimeout(() => controller?.abort(), timeoutMs);
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...fetchInit,
      signal: fetchInit.signal ?? controller?.signal,
      credentials: 'include',
      headers,
    });
  } catch {
    networkMonitor.reportNetworkFailure();
    throw new ApiError('Sem conexão com o servidor.', 0, 'NETWORK_ERROR');
  } finally {
    if (timer !== undefined) {
      window.clearTimeout(timer);
    }
  }

  if (res.status === 502 || res.status === 503 || res.status === 504) {
    networkMonitor.reportNetworkFailure();
  } else {
    networkMonitor.reportNetworkSuccess();
  }

  if (res.status === 204) {
    return {} as T;
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      if (!res.ok) {
        throw new ApiError(text || `Erro HTTP ${res.status}`, res.status);
      }
    }
  }

  if (!res.ok) {
    throw new ApiError(
      typeof json.error === 'string' ? json.error : `Erro HTTP ${res.status}`,
      res.status,
      typeof json.code === 'string' ? json.code : 'API_ERROR',
      json.details
    );
  }

  return json as T;
}

export const api = {
  // Auth
  getAuthProviders: () => request<AuthProvidersInfo>('/api/auth/providers', { timeoutMs: 6000 }),
  me: () =>
    request<{ user: AuthUser; usingDefaultPassword: boolean }>('/api/auth/me', {
      timeoutMs: 6000,
    }),
  login: (username: string, password: string) =>
    request<{ user: AuthUser; expiresAt: string; usingDefaultPassword: boolean }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      }
    ),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  listSessions: () => request<{ sessions: SessionInfo[] }>('/api/auth/sessions'),
  revokeOtherSessions: () =>
    request<{ ok: boolean; revoked: number }>('/api/auth/sessions/others', { method: 'DELETE' }),

  // Remotes
  getProviders: async () => {
    const res = await request<{ providers: ProviderDefinition[] }>('/api/remotes/providers');
    void setCachedProviders(res.providers);
    return res;
  },
  listRemotes: async (withAbout = false) => {
    const res = await request<{ remotes: RemoteInfo[] }>(
      `/api/remotes${withAbout ? '?withAbout=1' : ''}`
    );
    void setCachedRemotes(res.remotes, withAbout);
    return res;
  },
  getRemoteAbout: (name: string) =>
    request<RemoteAbout>(`/api/remotes/${encodeURIComponent(name)}/about`),
  createRemote: (name: string, providerId: string, parameters: Record<string, string>) =>
    request<{ ok: boolean; name: string; type: string }>('/api/remotes', {
      method: 'POST',
      body: JSON.stringify({ name, providerId, parameters }),
    }),
  updateRemote: (name: string, parameters: Record<string, string>) =>
    request<{ ok: boolean; name: string }>(`/api/remotes/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: JSON.stringify({ parameters }),
    }),
  deleteRemote: async (name: string) => {
    const res = await request<{ ok: boolean }>(`/api/remotes/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    });
    void invalidateRemoteCache(name);
    return res;
  },
  testRemote: (name: string) =>
    request<{ ok: boolean; latencyMs: number; rootItemsCount?: number; error?: string }>(
      `/api/remotes/${encodeURIComponent(name)}/test`,
      { method: 'POST' }
    ),
  buildOAuthUrl: (payload: {
    providerId: string;
    clientId: string;
    redirectUri: string;
    scope?: string;
  }) =>
    request<{ url: string }>('/api/remotes/oauth/url', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  exchangeOAuthCode: (payload: {
    providerId: string;
    clientId: string;
    clientSecret: string;
    code: string;
    redirectUri: string;
  }) =>
    request<{ token: string }>('/api/remotes/oauth/exchange', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  previewImportConf: (content: string) =>
    request<{ remotes: Array<{ name: string; type: string; exists: boolean; paramCount: number }> }>(
      '/api/remotes/import/preview',
      { method: 'POST', body: JSON.stringify({ content }) }
    ),
  importConf: (content: string, overwrite: boolean, selectedNames?: string[]) =>
    request<{
      imported: string[];
      skipped: string[];
      failed: Array<{ name: string; error: string }>;
    }>('/api/remotes/import', {
      method: 'POST',
      body: JSON.stringify({ content, overwrite, selectedNames }),
    }),

  // Files
  listFiles: async (remote: string, path = '') => {
    const params = new URLSearchParams({ remote, path });
    const res = await request<{ remote: string; path: string; items: FileItem[] }>(
      `/api/files/list?${params}`
    );
    void setCachedListing(remote, path, res.items);
    return res;
  },
  searchFiles: (remote: string, path: string, q: string) => {
    const params = new URLSearchParams({ remote, path, q });
    return request<{ remote: string; path: string; items: FileItem[] }>(
      `/api/files/search?${params}`
    );
  },
  mkdir: async (remote: string, path: string) => {
    const res = await request<{ ok: boolean }>('/api/files/mkdir', {
      method: 'POST',
      body: JSON.stringify({ remote, path }),
    });
    await Promise.all([
      invalidateFolderCache(remote, getParentPath(path)),
      invalidateFolderCache(remote, path),
    ]);
    return res;
  },
  renameFile: async (remote: string, path: string, newName: string, isDir: boolean) => {
    const res = await request<{ ok: boolean; newPath: string }>('/api/files/rename', {
      method: 'POST',
      body: JSON.stringify({ remote, path, newName, isDir }),
    });
    await Promise.all([
      invalidateFolderCache(remote, getParentPath(path)),
      isDir ? invalidateFolderCache(remote, path, true) : Promise.resolve(),
    ]);
    return res;
  },
  deleteFiles: async (remote: string, items: Array<{ path: string; isDir: boolean }>) => {
    const res = await request<{ ok: boolean; deletedCount: number }>('/api/files/delete', {
      method: 'POST',
      body: JSON.stringify({ remote, items }),
    });
    const parentSet = new Set<string>();
    const tasks: Array<Promise<void>> = [];
    for (const item of items) {
      parentSet.add(getParentPath(item.path));
      if (item.isDir) {
        tasks.push(invalidateFolderCache(remote, item.path, true));
      }
    }
    for (const parent of parentSet) {
      tasks.push(invalidateFolderCache(remote, parent));
    }
    await Promise.all(tasks);
    return res;
  },
  publicLink: (remote: string, path: string, expire?: string) =>
    request<{ url: string }>('/api/files/publiclink', {
      method: 'POST',
      body: JSON.stringify({ remote, path, expire }),
    }),
  uploadFiles: async (
    remote: string,
    path: string,
    files: File[],
    onProgress?: (percent: number) => void
  ): Promise<{ ok: boolean; uploaded: string[] }> => {
    if (files.length === 0) {
      return { ok: true, uploaded: [] };
    }

    // Interleave largest and smallest files (mirrors --order-by size,mixed,50)
    // so large uploads saturate bandwidth while small files finish metadata calls in parallel.
    const sorted = [...files].sort((a, b) => b.size - a.size);
    const mixed: File[] = [];
    let lo = 0;
    let hi = sorted.length - 1;
    while (lo <= hi) {
      mixed.push(sorted[lo++]);
      if (lo <= hi) mixed.push(sorted[hi--]);
    }

    const totalBytes = Math.max(
      1,
      mixed.reduce((acc, f) => acc + Math.max(1, f.size), 0)
    );
    const loadedByIdx = new Array<number>(mixed.length).fill(0);
    const uploaded: string[] = [];

    const reportProgress = () => {
      if (!onProgress) return;
      const sum = loadedByIdx.reduce((a, b) => a + b, 0);
      onProgress(Math.min(100, Math.round((sum / totalBytes) * 100)));
    };

    const uploadSingle = (file: File, idx: number): Promise<string[]> =>
      new Promise((resolve, reject) => {
        const formData = new FormData();
        formData.append('files', file, file.name);
        const xhr = new XMLHttpRequest();
        const params = new URLSearchParams({ remote, path });
        xhr.open('POST', `/api/files/upload?${params.toString()}`);
        xhr.withCredentials = true;

        const targetSize = Math.max(1, file.size);
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) {
            loadedByIdx[idx] = Math.min(
              targetSize,
              Math.round((ev.loaded / Math.max(1, ev.total)) * targetSize)
            );
            reportProgress();
          }
        };
        xhr.onload = () => {
          if (xhr.status === 502 || xhr.status === 503 || xhr.status === 504) {
            networkMonitor.reportNetworkFailure();
          } else {
            networkMonitor.reportNetworkSuccess();
          }
          try {
            const parsed = JSON.parse(xhr.responseText || '{}') as {
              uploaded?: string[];
              error?: string;
              code?: string;
            };
            if (xhr.status >= 200 && xhr.status < 300) {
              loadedByIdx[idx] = targetSize;
              reportProgress();
              resolve(parsed.uploaded ?? [file.name]);
            } else {
              reject(
                new ApiError(parsed.error || 'Erro ao enviar arquivos.', xhr.status, parsed.code)
              );
            }
          } catch {
            reject(new ApiError('Erro ao enviar arquivos.', xhr.status));
          }
        };
        xhr.onerror = () => {
          networkMonitor.reportNetworkFailure();
          reject(new ApiError('Sem conexão com o servidor durante o upload.', 0, 'NETWORK_ERROR'));
        };
        xhr.send(formData);
      });

    const concurrency = Math.min(4, mixed.length);
    let cursor = 0;
    const worker = async () => {
      while (cursor < mixed.length) {
        const idx = cursor++;
        const names = await uploadSingle(mixed[idx], idx);
        uploaded.push(...names);
      }
    };

    try {
      await Promise.all(Array.from({ length: concurrency }, () => worker()));
    } finally {
      void invalidateFolderCache(remote, path);
    }

    return { ok: true, uploaded };
  },

  // Jobs
  listJobs: (status = 'all') =>
    request<{ jobs: TransferJob[] }>(`/api/jobs?status=${encodeURIComponent(status)}`),
  createJob: async (payload: {
    mode: TransferMode;
    srcRemote: string;
    srcPath: string;
    dstRemote: string;
    dstPath: string;
    items?: TransferItemRef[];
    options?: TransferOptions;
  }) => {
    const res = await request<{ job: TransferJob }>('/api/jobs', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const tasks: Array<Promise<void>> = [
      invalidateFolderCache(
        payload.dstRemote,
        payload.dstPath,
        payload.mode === 'sync' || payload.mode === 'mirror'
      ),
    ];
    if (payload.mode === 'move') {
      tasks.push(invalidateFolderCache(payload.srcRemote, payload.srcPath, true));
    }
    await Promise.all(tasks);
    return res;
  },
  dryRun: (payload: {
    mode: TransferMode;
    srcRemote: string;
    srcPath: string;
    dstRemote: string;
    dstPath: string;
    options?: TransferOptions;
  }) =>
    request<{ result: DryRunResult }>('/api/jobs/dry-run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  cancelJob: (id: string) =>
    request<{ job: TransferJob }>(`/api/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
  retryJob: (id: string) =>
    request<{ job: TransferJob }>(`/api/jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' }),
  deleteJob: (id: string) =>
    request<{ ok: boolean }>(`/api/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  clearFinishedJobs: () =>
    request<{ ok: boolean; deleted: number }>('/api/jobs', { method: 'DELETE' }),

  // Schedules
  listSchedules: () => request<{ schedules: Schedule[] }>('/api/schedules'),
  createSchedule: (payload: {
    name: string;
    enabled?: boolean;
    cronExpression: string;
    timezone?: string;
    frequencyType?: 'daily' | 'weekly' | 'custom';
    frequencyConfig?: Record<string, unknown>;
    mode: TransferMode;
    srcRemote: string;
    srcPath: string;
    dstRemote: string;
    dstPath: string;
    options?: TransferOptions;
  }) =>
    request<{ schedule: Schedule }>('/api/schedules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSchedule: (id: string, payload: Record<string, unknown>) =>
    request<{ schedule: Schedule }>(`/api/schedules/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteSchedule: (id: string) =>
    request<{ ok: boolean }>(`/api/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  runScheduleNow: (id: string) =>
    request<{ job: TransferJob }>(`/api/schedules/${encodeURIComponent(id)}/run`, {
      method: 'POST',
    }),
  listScheduleRuns: (id: string) =>
    request<{ runs: ScheduleRun[] }>(`/api/schedules/${encodeURIComponent(id)}/runs`),
  previewCron: (cronExpression: string, timezone?: string) =>
    request<{ nextRuns: string[] }>('/api/schedules/preview-cron', {
      method: 'POST',
      body: JSON.stringify({ cronExpression, timezone }),
    }),

  // Settings & System
  getSettings: () => request<{ settings: AppSettings }>('/api/settings'),
  updateSettings: (payload: Partial<AppSettings>) =>
    request<{ settings: AppSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getSystemInfo: () => request<SystemInfo>('/api/system/info'),
};
