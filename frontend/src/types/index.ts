export interface AuthUser {
  id: number;
  username: string;
}

export interface AuthProvidersInfo {
  passwordEnabled: boolean;
  passwordLockedByEnv?: boolean;
  oidc: {
    enabled: boolean;
    name: string;
    loginUrl: string;
  };
}

export interface SessionInfo {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string;
  current: boolean;
}

export interface ProviderField {
  key: string;
  label: string;
  placeholder?: string;
  help?: string;
  type: 'text' | 'password' | 'textarea' | 'select' | 'number' | 'boolean';
  required?: boolean;
  secret?: boolean;
  defaultValue?: string;
  options?: Array<{ value: string; label: string }>;
}

export interface ProviderDefinition {
  id: string;
  rcloneType: string;
  name: string;
  category: 'cloud' | 's3' | 'protocol' | 'local';
  color: string;
  oauth: boolean;
  oauthAuthorizeCmd?: string;
  supportsCustomOAuthUrl?: boolean;
  defaultParams?: Record<string, string>;
  description: string;
  fields: ProviderField[];
}

export interface RemoteAbout {
  supported: boolean;
  total?: number;
  used?: number;
  free?: number;
  trashed?: number;
  other?: number;
}

export interface RemoteInfo {
  name: string;
  type: string;
  provider: string;
  safeParams: Record<string, string>;
  configuredSecrets: string[];
  about: RemoteAbout | null;
}

export interface FileItem {
  path: string;
  name: string;
  size: number;
  mimeType: string;
  modTime: string;
  isDir: boolean;
  id?: string;
}

export type TransferMode = 'copy' | 'move' | 'sync' | 'mirror';
export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'canceled';

export interface TransferItemRef {
  path: string;
  name: string;
  isDir: boolean;
}

export type SpeedProfileId = 'auto' | 'safe' | 'balanced' | 'turbo' | 'custom';

export interface TransferOptions {
  profile?: SpeedProfileId;
  transfers?: number;
  checkers?: number;
  bufferSizeMb?: number;
  multiThreadStreams?: number;
  orderBy?: string;
  retries?: number;
  fastList?: boolean;
  bwlimit?: string;
  include?: string[];
  exclude?: string[];
  ignoreExisting?: boolean;
  checksum?: boolean;
}

export interface TransferJob {
  id: string;
  mode: TransferMode;
  status: JobStatus;
  srcRemote: string;
  srcPath: string;
  dstRemote: string;
  dstPath: string;
  items: TransferItemRef[] | null;
  options: TransferOptions;
  rcloneJobId: number | null;
  rcloneGroup: string | null;
  progress: number;
  speed: number;
  avgSpeed: number;
  eta: number | null;
  bytesTransferred: number;
  bytesTotal: number;
  transfersDone: number;
  transfersTotal: number;
  currentFiles: Array<{ name: string; percentage: number; speed: number; size: number; bytes: number }>;
  errorsCount: number;
  errorLog: string;
  scheduleId: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface DryRunEntry {
  path: string;
  size: number;
  action: 'copy' | 'update' | 'delete' | 'skip' | 'move';
  reason?: string;
}

export interface DryRunResult {
  mode: TransferMode;
  srcFs: string;
  dstFs: string;
  summary: {
    copyCount: number;
    updateCount: number;
    deleteCount: number;
    skipCount: number;
    totalTransferBytes: number;
    totalDeleteBytes: number;
  };
  entries: DryRunEntry[];
  truncated: boolean;
  rcloneValidated: boolean;
  warnings: string[];
}

export type FrequencyType = 'daily' | 'weekly' | 'custom';

export interface Schedule {
  id: string;
  name: string;
  enabled: boolean;
  cronExpression: string;
  timezone: string;
  frequencyType: FrequencyType;
  frequencyConfig: Record<string, unknown>;
  mode: TransferMode;
  srcRemote: string;
  srcPath: string;
  dstRemote: string;
  dstPath: string;
  options: TransferOptions;
  lastRunAt: string | null;
  lastStatus: string | null;
  nextRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleRun {
  id: string;
  scheduleId: string;
  jobId: string | null;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  summary: string | null;
  errorMessage: string | null;
}

export interface AppSettings {
  theme: 'light' | 'dark' | 'system';
  language: 'pt-BR' | 'en-US';
  defaultTransfers: number;
  defaultCheckers: number;
  defaultBufferSizeMb: number;
  defaultMultiThreadStreams: number;
  defaultOrderBy: string;
  defaultFastList: boolean;
  defaultBwlimit: string;
  defaultChecksum: boolean;
  defaultIgnoreExisting: boolean;
  maxConcurrentJobs: number;
  disablePasswordLogin: boolean;
}

export interface SystemInfo {
  appVersion: string;
  timezone: string;
  trustProxy: boolean;
  rcloneConnected: boolean;
  rcloneVersion: string | null;
  remotesCount: number;
}
