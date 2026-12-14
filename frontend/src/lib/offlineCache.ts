import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { FileItem, ProviderDefinition, RemoteInfo } from '../types';

const DB_NAME = 'cloudbridge-offline-v1';
const DB_VERSION = 1;

const MAX_LISTING_ENTRIES = 200;
const MAX_LISTING_BYTES = 15 * 1024 * 1024; // ~15 MB cap with oldest-first eviction

export interface CachedListingEntry {
  key: string;
  remote: string;
  path: string;
  items: FileItem[];
  updatedAt: number;
  approxBytes: number;
}

interface MetaRecord {
  key: 'remotes' | 'providers';
  data: unknown;
  updatedAt: number;
}

interface CloudBridgeCacheDB extends DBSchema {
  listings: {
    key: string;
    value: CachedListingEntry;
    indexes: {
      'by-remote': string;
      'by-updated': number;
    };
  };
  meta: {
    key: 'remotes' | 'providers';
    value: MetaRecord;
  };
}

let dbPromise: Promise<IDBPDatabase<CloudBridgeCacheDB>> | null = null;

function getDb(): Promise<IDBPDatabase<CloudBridgeCacheDB>> | null {
  if (typeof indexedDB === 'undefined') return null;
  if (!dbPromise) {
    dbPromise = openDB<CloudBridgeCacheDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('listings')) {
          const store = db.createObjectStore('listings', { keyPath: 'key' });
          store.createIndex('by-remote', 'remote');
          store.createIndex('by-updated', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      },
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

export function normalizeCachePath(rawPath: string): string {
  return (rawPath || '').replace(/^\/+|\/+$/g, '');
}

export function makeListingKey(remote: string, rawPath: string): string {
  return `${remote}::/${normalizeCachePath(rawPath)}`;
}

function estimateBytes(items: FileItem[]): number {
  try {
    return JSON.stringify(items).length * 2;
  } catch {
    return items.length * 256;
  }
}

export async function getCachedListing(
  remote: string,
  rawPath: string
): Promise<CachedListingEntry | null> {
  if (!remote) return null;
  const pending = getDb();
  if (!pending) return null;
  try {
    const db = await pending;
    const entry = await db.get('listings', makeListingKey(remote, rawPath));
    return entry ?? null;
  } catch {
    return null;
  }
}

export async function setCachedListing(
  remote: string,
  rawPath: string,
  items: FileItem[]
): Promise<void> {
  if (!remote) return;
  const pending = getDb();
  if (!pending) return;
  try {
    const db = await pending;
    const path = normalizeCachePath(rawPath);
    const entry: CachedListingEntry = {
      key: makeListingKey(remote, path),
      remote,
      path,
      items,
      updatedAt: Date.now(),
      approxBytes: estimateBytes(items),
    };
    await db.put('listings', entry);
    await pruneListingsIfNeeded(db);
  } catch {
    // Ignore quota or private-mode IndexedDB errors
  }
}

async function pruneListingsIfNeeded(db: IDBPDatabase<CloudBridgeCacheDB>): Promise<void> {
  const tx = db.transaction('listings', 'readwrite');
  const index = tx.store.index('by-updated');
  const entries = await index.getAll();

  if (entries.length === 0) {
    await tx.done;
    return;
  }

  let totalBytes = entries.reduce((sum, e) => sum + (e.approxBytes || 0), 0);
  let remainingCount = entries.length;

  // entries from 'by-updated' index are ordered ascending (oldest first)
  for (const oldest of entries) {
    if (remainingCount <= MAX_LISTING_ENTRIES && totalBytes <= MAX_LISTING_BYTES) {
      break;
    }
    await tx.store.delete(oldest.key);
    remainingCount--;
    totalBytes -= oldest.approxBytes || 0;
  }

  await tx.done;
}

export async function invalidateFolderCache(
  remote: string,
  rawPath: string,
  includeSubtree = false
): Promise<void> {
  if (!remote) return;
  const pending = getDb();
  if (!pending) return;
  try {
    const db = await pending;
    const norm = normalizeCachePath(rawPath);
    if (!includeSubtree) {
      await db.delete('listings', makeListingKey(remote, norm));
      return;
    }

    const tx = db.transaction('listings', 'readwrite');
    const entries = await tx.store.index('by-remote').getAll(remote);
    for (const entry of entries) {
      if (!norm || entry.path === norm || entry.path.startsWith(`${norm}/`)) {
        await tx.store.delete(entry.key);
      }
    }
    await tx.done;
  } catch {
    // ignore
  }
}

export async function invalidateRemoteCache(remote: string): Promise<void> {
  if (!remote) return;
  const pending = getDb();
  if (!pending) return;
  try {
    const db = await pending;
    const tx = db.transaction('listings', 'readwrite');
    const keys = await tx.store.index('by-remote').getAllKeys(remote);
    for (const key of keys) {
      await tx.store.delete(key);
    }
    await tx.done;
  } catch {
    // ignore
  }
}

export async function getCachedRemotes(): Promise<{
  remotes: RemoteInfo[];
  updatedAt: number;
} | null> {
  const pending = getDb();
  if (!pending) return null;
  try {
    const db = await pending;
    const rec = await db.get('meta', 'remotes');
    if (!rec || !Array.isArray(rec.data)) return null;
    return { remotes: rec.data as RemoteInfo[], updatedAt: rec.updatedAt };
  } catch {
    return null;
  }
}

export async function setCachedRemotes(remotes: RemoteInfo[], withAbout: boolean): Promise<void> {
  const pending = getDb();
  if (!pending) return;
  try {
    const db = await pending;
    let merged = remotes;
    if (!withAbout) {
      const existing = await db.get('meta', 'remotes');
      if (existing && Array.isArray(existing.data)) {
        const aboutByName = new Map(
          (existing.data as RemoteInfo[])
            .filter((r) => Boolean(r.about))
            .map((r) => [r.name, r.about])
        );
        merged = remotes.map((r) =>
          r.about ? r : { ...r, about: aboutByName.get(r.name) ?? null }
        );
      }
    }
    await db.put('meta', {
      key: 'remotes',
      data: merged,
      updatedAt: Date.now(),
    });
  } catch {
    // ignore
  }
}

export async function getCachedProviders(): Promise<ProviderDefinition[] | null> {
  const pending = getDb();
  if (!pending) return null;
  try {
    const db = await pending;
    const rec = await db.get('meta', 'providers');
    if (!rec || !Array.isArray(rec.data)) return null;
    return rec.data as ProviderDefinition[];
  } catch {
    return null;
  }
}

export async function setCachedProviders(providers: ProviderDefinition[]): Promise<void> {
  const pending = getDb();
  if (!pending) return;
  try {
    const db = await pending;
    await db.put('meta', {
      key: 'providers',
      data: providers,
      updatedAt: Date.now(),
    });
  } catch {
    // ignore
  }
}

export async function clearAllOfflineCache(): Promise<void> {
  const pending = getDb();
  if (!pending) return;
  try {
    const db = await pending;
    await Promise.all([db.clear('listings'), db.clear('meta')]);
  } catch {
    // ignore
  }
}
