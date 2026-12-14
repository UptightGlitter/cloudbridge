import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export type PreviewCategory = 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'unsupported';

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif', 'ico']);
const VIDEO_EXTS = new Set(['mp4', 'webm', 'ogg', 'mov', 'm4v']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'flac', 'm4a', 'aac', 'oga', 'opus']);
const TEXT_EXTS = new Set([
  'txt', 'md', 'markdown', 'json', 'yaml', 'yml', 'toml', 'ini', 'conf', 'cfg', 'env',
  'csv', 'tsv', 'xml', 'html', 'htm', 'css', 'scss', 'js', 'jsx', 'ts', 'tsx',
  'py', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'sh', 'bash', 'zsh', 'sql', 'log', 'dockerfile',
]);

export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx <= 0) return '';
  return filename.slice(idx + 1).toLowerCase();
}

export function getPreviewCategory(filename: string, mimeType = ''): PreviewCategory {
  const ext = getExtension(filename);
  const lowerMime = mimeType.toLowerCase();

  if (IMAGE_EXTS.has(ext) || lowerMime.startsWith('image/')) return 'image';
  if (VIDEO_EXTS.has(ext) || lowerMime.startsWith('video/')) return 'video';
  if (AUDIO_EXTS.has(ext) || lowerMime.startsWith('audio/')) return 'audio';
  if (ext === 'pdf' || lowerMime === 'application/pdf') return 'pdf';
  if (TEXT_EXTS.has(ext) || lowerMime.startsWith('text/') || lowerMime === 'application/json') {
    return 'text';
  }
  return 'unsupported';
}

export function buildContentUrl(remote: string, path: string, download = false): string {
  const params = new URLSearchParams({
    remote,
    path,
    download: download ? '1' : '0',
  });
  return `/api/files/content?${params.toString()}`;
}

export function getParentPath(currentPath: string): string {
  const clean = currentPath.replace(/^\/+|\/+$/g, '');
  if (!clean) return '';
  const parts = clean.split('/');
  parts.pop();
  return parts.join('/');
}

export function joinRemotePath(base: string, name: string): string {
  const cleanBase = base.replace(/^\/+|\/+$/g, '');
  const cleanName = name.replace(/^\/+|\/+$/g, '');
  if (!cleanBase) return cleanName;
  if (!cleanName) return cleanBase;
  return `${cleanBase}/${cleanName}`;
}
