import type { FastifyBaseLogger } from 'fastify';
import { getInternalFlag, getSettings, setInternalFlag } from '../db/database.js';
import { rclone } from './rcloneClient.js';

const NS_PER_SECOND = 1_000_000_000;
const REMOTE_TUNING_MIGRATION_KEY = '_migration_provider_tuning_v2';

/**
 * Applies optimal global options to the running `rclone rcd` daemon via `options/set`
 * and performs a one-time non-destructive upgrade of existing Drime, OneDrive,
 * Google Drive, and Dropbox remotes so users benefit immediately after pulling the image.
 */
export async function syncRcloneGlobalOptions(): Promise<void> {
  const settings = getSettings();
  await rclone.setGlobalOptions({
    Transfers: Math.min(64, Math.max(1, settings.defaultTransfers || 8)),
    Checkers: Math.min(64, Math.max(1, settings.defaultCheckers || 8)),
    BufferSize: Math.min(512, Math.max(4, settings.defaultBufferSizeMb || 64)) * 1024 * 1024,
    MultiThreadStreams: Math.min(32, Math.max(0, settings.defaultMultiThreadStreams ?? 0)),
    MultiThreadCutoff: 64 * 1024 * 1024,
    OrderBy: (settings.defaultOrderBy || 'size,mixed,50').trim(),
    Timeout: 5 * 60 * NS_PER_SECOND,
    ConnectTimeout: 60 * NS_PER_SECOND,
    LowLevelRetries: 10,
  });
}

export async function tuneRcloneDaemonAndRemotes(log: FastifyBaseLogger): Promise<void> {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const ok = await rclone.ping();
    if (!ok) {
      await new Promise((r) => setTimeout(r, 2_000));
      continue;
    }

    try {
      await syncRcloneGlobalOptions();
    } catch (err) {
      log.warn({ err: String(err) }, 'Could not apply global rclone rcd options');
    }

    if (!getInternalFlag(REMOTE_TUNING_MIGRATION_KEY)) {
      try {
        const dumped = await rclone.dumpConfig();
        const tunedNames: string[] = [];

        for (const [name, raw] of Object.entries(dumped)) {
          const type = (raw.type || '').toLowerCase();
          const patch: Record<string, string> = {};

          if (type === 'drime') {
            // Migrate blank or legacy 32Mi cutoff to 1M so files >1M bypass Drime's slow API proxy
            if (!raw.upload_cutoff || raw.upload_cutoff === '32Mi') {
              patch.upload_cutoff = '1M';
            }
            if (!raw.chunk_size || raw.chunk_size === '32Mi') {
              patch.chunk_size = '16Mi';
            }
            if (!raw.upload_concurrency || raw.upload_concurrency === '6') {
              patch.upload_concurrency = '4';
            }
          } else if (type === 'onedrive') {
            // 60Mi = 192 * 320KiB (6x bigger than rclone's 10Mi default, fewer Graph API roundtrips)
            if (!raw.chunk_size || raw.chunk_size === '50Mi') {
              patch.chunk_size = '60Mi';
            }
          } else if (type === 'drive') {
            if (!raw.chunk_size) {
              patch.chunk_size = '64M';
            }
          } else if (type === 'dropbox') {
            if (!raw.chunk_size) {
              patch.chunk_size = '48M';
            }
          }

          if (Object.keys(patch).length > 0) {
            await rclone.updateRemote(name, patch, false);
            tunedNames.push(`${name}(${type})`);
          }
        }

        await rclone.clearFsCache();
        setInternalFlag(REMOTE_TUNING_MIGRATION_KEY, true);
        if (tunedNames.length > 0) {
          log.info({ tunedRemotes: tunedNames }, 'Auto-tuned existing rclone remotes for high-speed upload');
        }
      } catch (err) {
        log.warn({ err: String(err) }, 'Deferred remote upload auto-tuning');
      }
    }

    return;
  }
}
