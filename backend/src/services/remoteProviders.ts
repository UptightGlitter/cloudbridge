import { AppError } from '../utils/errors.js';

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

export const PROVIDERS: ProviderDefinition[] = [
  {
    id: 'drive',
    rcloneType: 'drive',
    name: 'Google Drive',
    category: 'cloud',
    color: '#4285F4',
    oauth: true,
    oauthAuthorizeCmd: 'rclone authorize "drive"',
    supportsCustomOAuthUrl: true,
    description: 'Armazenamento em nuvem do Google (Meu Drive e Drives Compartilhados).',
    fields: [
      {
        key: 'token',
        label: 'Token OAuth (JSON)',
        type: 'textarea',
        required: true,
        secret: true,
        placeholder: '{"access_token":"...","token_type":"Bearer","refresh_token":"...","expiry":"..."}',
        help: 'Cole aqui o JSON gerado pelo comando rclone authorize "drive" ou use o fluxo OAuth personalizado.',
      },
      {
        key: 'scope',
        label: 'Permissão (Scope)',
        type: 'select',
        defaultValue: 'drive',
        options: [
          { value: 'drive', label: 'Acesso completo (drive)' },
          { value: 'drive.readonly', label: 'Somente leitura (drive.readonly)' },
          { value: 'drive.file', label: 'Apenas arquivos criados pelo app (drive.file)' },
        ],
      },
      {
        key: 'root_folder_id',
        label: 'ID da Pasta Raiz (opcional)',
        type: 'text',
        placeholder: 'Deixe em branco para usar a raiz do Drive',
      },
      {
        key: 'team_drive',
        label: 'ID do Drive Compartilhado (opcional)',
        type: 'text',
        placeholder: 'Opcional: ID de um Shared Drive',
      },
      {
        key: 'chunk_size',
        label: 'Tamanho do chunk de upload (recomendado VPS: 64M)',
        type: 'text',
        defaultValue: '64M',
        placeholder: '64M (múltiplo de 256K: 32M, 64M, 128M)',
      },
      {
        key: 'client_id',
        label: 'OAuth Client ID (opcional)',
        type: 'text',
        placeholder: 'Opcional: seu próprio Client ID no Google Cloud',
      },
      {
        key: 'client_secret',
        label: 'OAuth Client Secret (opcional)',
        type: 'password',
        secret: true,
        placeholder: 'Opcional: seu próprio Client Secret',
      },
    ],
  },
  {
    id: 'onedrive',
    rcloneType: 'onedrive',
    name: 'Microsoft OneDrive',
    category: 'cloud',
    color: '#0078D4',
    oauth: true,
    oauthAuthorizeCmd: 'rclone authorize "onedrive"',
    supportsCustomOAuthUrl: true,
    description: 'OneDrive Pessoal, OneDrive for Business e SharePoint.',
    fields: [
      {
        key: 'token',
        label: 'Token OAuth (JSON)',
        type: 'textarea',
        required: true,
        secret: true,
        placeholder: '{"access_token":"...","token_type":"Bearer","refresh_token":"...","expiry":"..."}',
        help: 'Cole o JSON gerado por rclone authorize "onedrive".',
      },
      {
        key: 'drive_type',
        label: 'Tipo de Conta',
        type: 'select',
        defaultValue: 'personal',
        options: [
          { value: 'personal', label: 'OneDrive Pessoal' },
          { value: 'business', label: 'OneDrive for Business' },
          { value: 'documentLibrary', label: 'SharePoint Document Library' },
        ],
      },
      {
        key: 'drive_id',
        label: 'Drive ID (opcional — detectado automaticamente)',
        type: 'text',
        placeholder: 'Deixe em branco para detectar automaticamente via Microsoft Graph',
      },
      {
        key: 'chunk_size',
        label: 'Tamanho do chunk de upload (recomendado: 60Mi — múltiplo de 320Ki)',
        type: 'text',
        defaultValue: '60Mi',
        placeholder: '60Mi (múltiplo exato de 320KiB: 10Mi, 50Mi, 60Mi, 100Mi)',
      },
      {
        key: 'client_id',
        label: 'App Client ID (opcional)',
        type: 'text',
      },
      {
        key: 'client_secret',
        label: 'App Client Secret (opcional)',
        type: 'password',
        secret: true,
      },
    ],
  },
  {
    id: 'dropbox',
    rcloneType: 'dropbox',
    name: 'Dropbox',
    category: 'cloud',
    color: '#0061FF',
    oauth: true,
    oauthAuthorizeCmd: 'rclone authorize "dropbox"',
    supportsCustomOAuthUrl: true,
    description: 'Armazenamento em nuvem Dropbox pessoal ou equipes.',
    fields: [
      {
        key: 'token',
        label: 'Token OAuth (JSON)',
        type: 'textarea',
        required: true,
        secret: true,
        placeholder: '{"access_token":"...","token_type":"bearer","refresh_token":"...","expiry":"..."}',
        help: 'Cole o JSON gerado por rclone authorize "dropbox".',
      },
      {
        key: 'client_id',
        label: 'App Key / Client ID (opcional)',
        type: 'text',
      },
      {
        key: 'client_secret',
        label: 'App Secret / Client Secret (opcional)',
        type: 'password',
        secret: true,
      },
    ],
  },
  {
    id: 'drime',
    rcloneType: 'drime',
    name: 'Drime',
    category: 'cloud',
    color: '#16A34A',
    oauth: false,
    description:
      'Drime Cloud Storage (backend nativo do rclone v1.73+). Conecta via API Access Token gerado no painel do Drime.',
    fields: [
      {
        key: 'access_token',
        label: 'API Access Token',
        type: 'password',
        required: true,
        secret: true,
        placeholder: 'Cole aqui o token gerado em Drime → Settings → Developer',
        help: 'Acesse drime.cloud → Settings → Developer, crie um API token e cole aqui. Obs.: o cofre (Vault) criptografado no navegador não é acessível via API/rclone.',
      },
      {
        key: 'workspace_id',
        label: 'Workspace ID (opcional)',
        type: 'text',
        placeholder: 'Deixe em branco para usar sua conta principal',
      },
      {
        key: 'root_folder_id',
        label: 'ID da Pasta Raiz (opcional)',
        type: 'text',
        placeholder: 'Deixe em branco para acessar a raiz do Drime',
      },
      {
        key: 'hard_delete',
        label: 'Excluir permanentemente (sem enviar para a lixeira)',
        type: 'boolean',
        defaultValue: 'false',
      },
      {
        key: 'upload_cutoff',
        label: 'Limite para upload multipart direto S3/R2 (recomendado: 1M)',
        type: 'text',
        defaultValue: '1M',
        placeholder: '1M (arquivos > 1M sobem via multipart direto em alta velocidade)',
        help: 'Com 1M, arquivos maiores que 1 MB evitam o upload simples lento pela API do Drime e sobem direto via multipart paralelo.',
      },
      {
        key: 'chunk_size',
        label: 'Tamanho do chunk multipart (recomendado: 16Mi)',
        type: 'text',
        defaultValue: '16Mi',
        placeholder: '16Mi ou 32Mi',
      },
      {
        key: 'upload_concurrency',
        label: 'Concorrência de chunks por arquivo (recomendado: 4)',
        type: 'number',
        defaultValue: '4',
        placeholder: '4',
      },
    ],
  },
  {
    id: 'mega',
    rcloneType: 'mega',
    name: 'MEGA',
    category: 'cloud',
    color: '#D9272E',
    oauth: false,
    description: 'Armazenamento criptografado MEGA usando e-mail, senha e suporte opcional a 2FA (TOTP).',
    fields: [
      {
        key: 'user',
        label: 'E-mail da conta MEGA',
        type: 'text',
        required: true,
        placeholder: 'usuario@exemplo.com',
      },
      {
        key: 'pass',
        label: 'Senha',
        type: 'password',
        required: true,
        secret: true,
        help: 'A senha será ofuscada automaticamente pelo rclone ao salvar.',
      },
      {
        key: '2fa',
        label: 'Código de Segurança 2FA (opcional)',
        type: 'text',
        secret: true,
        placeholder: 'Ex: 123456',
        help: 'Preencha com o código de 6 dígitos atual do seu app autenticador se sua conta MEGA tiver 2FA ativado. Caso o container reinicie depois, edite a nuvem e informe um novo código.',
      },
      {
        key: 'use_https',
        label: 'Forçar HTTPS nas transferências',
        type: 'boolean',
        defaultValue: 'false',
      },
      {
        key: 'hard_delete',
        label: 'Excluir permanentemente (sem enviar para a lixeira)',
        type: 'boolean',
        defaultValue: 'false',
      },
    ],
  },
  {
    id: 'pcloud',
    rcloneType: 'pcloud',
    name: 'pCloud',
    category: 'cloud',
    color: '#17C6B9',
    oauth: true,
    oauthAuthorizeCmd: 'rclone authorize "pcloud"',
    supportsCustomOAuthUrl: true,
    description: 'Armazenamento pCloud (região EUA ou Europa).',
    fields: [
      {
        key: 'token',
        label: 'Token OAuth (JSON)',
        type: 'textarea',
        required: true,
        secret: true,
        placeholder: '{"access_token":"...","token_type":"bearer","expiry":"0001-01-01T00:00:00Z"}',
      },
      {
        key: 'hostname',
        label: 'Região do Servidor',
        type: 'select',
        defaultValue: 'api.pcloud.com',
        options: [
          { value: 'api.pcloud.com', label: 'Estados Unidos (api.pcloud.com)' },
          { value: 'eapi.pcloud.com', label: 'Europa (eapi.pcloud.com)' },
        ],
      },
    ],
  },
  {
    id: 'box',
    rcloneType: 'box',
    name: 'Box',
    category: 'cloud',
    color: '#0061D5',
    oauth: true,
    oauthAuthorizeCmd: 'rclone authorize "box"',
    supportsCustomOAuthUrl: true,
    description: 'Armazenamento corporativo e pessoal Box.',
    fields: [
      {
        key: 'token',
        label: 'Token OAuth (JSON)',
        type: 'textarea',
        required: true,
        secret: true,
        placeholder: '{"access_token":"...","token_type":"bearer","refresh_token":"...","expiry":"..."}',
      },
      {
        key: 'client_id',
        label: 'Client ID (opcional)',
        type: 'text',
      },
      {
        key: 'client_secret',
        label: 'Client Secret (opcional)',
        type: 'password',
        secret: true,
      },
    ],
  },
  {
    id: 's3',
    rcloneType: 's3',
    name: 'Amazon S3 / Compatível',
    category: 's3',
    color: '#FF9900',
    oauth: false,
    defaultParams: { provider: 'AWS' },
    description: 'Amazon S3, MinIO, DigitalOcean Spaces e qualquer storage compatível com S3.',
    fields: [
      {
        key: 'provider',
        label: 'Provedor S3',
        type: 'select',
        defaultValue: 'AWS',
        options: [
          { value: 'AWS', label: 'Amazon Web Services (AWS S3)' },
          { value: 'Minio', label: 'MinIO' },
          { value: 'DigitalOcean', label: 'DigitalOcean Spaces' },
          { value: 'Ceph', label: 'Ceph' },
          { value: 'Other', label: 'Outro compatível com S3' },
        ],
      },
      {
        key: 'access_key_id',
        label: 'Access Key ID',
        type: 'text',
        required: true,
        secret: true,
        placeholder: 'AKIA...',
      },
      {
        key: 'secret_access_key',
        label: 'Secret Access Key',
        type: 'password',
        required: true,
        secret: true,
      },
      {
        key: 'region',
        label: 'Região',
        type: 'text',
        defaultValue: 'us-east-1',
        placeholder: 'us-east-1, sa-east-1...',
      },
      {
        key: 'endpoint',
        label: 'Endpoint personalizado (opcional para AWS)',
        type: 'text',
        placeholder: 'https://s3.exemplo.com',
      },
    ],
  },
  {
    id: 'b2',
    rcloneType: 'b2',
    name: 'Backblaze B2',
    category: 's3',
    color: '#E21E29',
    oauth: false,
    description: 'Backblaze B2 Cloud Storage usando Application Key.',
    fields: [
      {
        key: 'account',
        label: 'Account ID ou Key ID',
        type: 'text',
        required: true,
        placeholder: '004a1b2c3d4e...',
      },
      {
        key: 'key',
        label: 'Application Key',
        type: 'password',
        required: true,
        secret: true,
      },
      {
        key: 'hard_delete',
        label: 'Excluir permanentemente (sem ocultar versões)',
        type: 'boolean',
        defaultValue: 'false',
      },
    ],
  },
  {
    id: 'wasabi',
    rcloneType: 's3',
    name: 'Wasabi',
    category: 's3',
    color: '#00CE3E',
    oauth: false,
    defaultParams: { provider: 'Wasabi' },
    description: 'Wasabi Hot Cloud Storage (protocolo S3).',
    fields: [
      {
        key: 'access_key_id',
        label: 'Access Key',
        type: 'text',
        required: true,
        secret: true,
      },
      {
        key: 'secret_access_key',
        label: 'Secret Key',
        type: 'password',
        required: true,
        secret: true,
      },
      {
        key: 'region',
        label: 'Região',
        type: 'select',
        defaultValue: 'us-east-1',
        options: [
          { value: 'us-east-1', label: 'us-east-1 (N. Virginia)' },
          { value: 'us-east-2', label: 'us-east-2 (N. Virginia)' },
          { value: 'us-central-1', label: 'us-central-1 (Texas)' },
          { value: 'us-west-1', label: 'us-west-1 (Oregon)' },
          { value: 'eu-central-1', label: 'eu-central-1 (Amsterdam)' },
          { value: 'eu-west-1', label: 'eu-west-1 (London)' },
          { value: 'ap-northeast-1', label: 'ap-northeast-1 (Tokyo)' },
        ],
      },
      {
        key: 'endpoint',
        label: 'Endpoint Wasabi',
        type: 'text',
        defaultValue: 's3.wasabisys.com',
        placeholder: 's3.us-east-1.wasabisys.com',
      },
    ],
  },
  {
    id: 'r2',
    rcloneType: 's3',
    name: 'Cloudflare R2',
    category: 's3',
    color: '#F38020',
    oauth: false,
    defaultParams: { provider: 'Cloudflare', region: 'auto' },
    description: 'Cloudflare R2 Object Storage sem taxas de egress.',
    fields: [
      {
        key: 'access_key_id',
        label: 'Access Key ID',
        type: 'text',
        required: true,
        secret: true,
      },
      {
        key: 'secret_access_key',
        label: 'Secret Access Key',
        type: 'password',
        required: true,
        secret: true,
      },
      {
        key: 'endpoint',
        label: 'Endpoint da Conta R2',
        type: 'text',
        required: true,
        placeholder: 'https://<ACCOUNT_ID>.r2.cloudflarestorage.com',
      },
      {
        key: 'acl',
        label: 'ACL padrão',
        type: 'text',
        defaultValue: 'private',
      },
    ],
  },
  {
    id: 'ftp',
    rcloneType: 'ftp',
    name: 'FTP / FTPS',
    category: 'protocol',
    color: '#64748B',
    oauth: false,
    description: 'Servidor FTP tradicional ou seguro com TLS (FTPS).',
    fields: [
      { key: 'host', label: 'Host / Endereço', type: 'text', required: true, placeholder: 'ftp.exemplo.com' },
      { key: 'port', label: 'Porta', type: 'number', defaultValue: '21', placeholder: '21' },
      { key: 'user', label: 'Usuário', type: 'text', required: true },
      { key: 'pass', label: 'Senha', type: 'password', required: true, secret: true },
      { key: 'explicit_tls', label: 'Usar FTPS (Explicit TLS)', type: 'boolean', defaultValue: 'false' },
    ],
  },
  {
    id: 'sftp',
    rcloneType: 'sftp',
    name: 'SFTP (SSH)',
    category: 'protocol',
    color: '#0F766E',
    oauth: false,
    description: 'Transferência segura via SSH/SFTP com senha ou chave privada.',
    fields: [
      { key: 'host', label: 'Host / IP', type: 'text', required: true, placeholder: 'servidor.exemplo.com' },
      { key: 'port', label: 'Porta SSH', type: 'number', defaultValue: '22', placeholder: '22' },
      { key: 'user', label: 'Usuário', type: 'text', required: true },
      { key: 'pass', label: 'Senha (opcional se usar chave)', type: 'password', secret: true },
      {
        key: 'key_pem',
        label: 'Chave Privada PEM (opcional)',
        type: 'textarea',
        secret: true,
        placeholder: '-----BEGIN OPENSSH PRIVATE KEY-----',
      },
    ],
  },
  {
    id: 'webdav',
    rcloneType: 'webdav',
    name: 'WebDAV',
    category: 'protocol',
    color: '#7C3AED',
    oauth: false,
    description: 'Nextcloud, ownCloud, SharePoint ou qualquer servidor WebDAV.',
    fields: [
      {
        key: 'url',
        label: 'URL do WebDAV',
        type: 'text',
        required: true,
        placeholder: 'https://cloud.exemplo.com/remote.php/dav/files/usuario/',
      },
      {
        key: 'vendor',
        label: 'Tipo de Servidor',
        type: 'select',
        defaultValue: 'other',
        options: [
          { value: 'nextcloud', label: 'Nextcloud' },
          { value: 'owncloud', label: 'ownCloud' },
          { value: 'sharepoint', label: 'SharePoint' },
          { value: 'other', label: 'Outro WebDAV' },
        ],
      },
      { key: 'user', label: 'Usuário', type: 'text', required: true },
      { key: 'pass', label: 'Senha / App Password', type: 'password', required: true, secret: true },
    ],
  },
  {
    id: 'local',
    rcloneType: 'local',
    name: 'Armazenamento Local',
    category: 'local',
    color: '#475569',
    oauth: false,
    description: 'Pasta local montada no container rclone (ex.: /local-storage).',
    fields: [
      {
        key: 'nounc',
        label: 'Desabilitar caminhos UNC',
        type: 'boolean',
        defaultValue: 'false',
      },
    ],
  },
];

export function getProviderById(id: string): ProviderDefinition | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

interface CustomOAuthEndpoints {
  authUrl: string;
  tokenUrl: string;
  defaultScope: string;
  extraAuthParams?: Record<string, string>;
}

const CUSTOM_OAUTH_MAP: Record<string, CustomOAuthEndpoints> = {
  drive: {
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    defaultScope: 'https://www.googleapis.com/auth/drive',
    extraAuthParams: { access_type: 'offline', prompt: 'consent' },
  },
  onedrive: {
    authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    defaultScope: 'Files.Read Files.ReadWrite Files.Read.All Files.ReadWrite.All Sites.Read.All offline_access',
  },
  dropbox: {
    authUrl: 'https://www.dropbox.com/oauth2/authorize',
    tokenUrl: 'https://api.dropboxapi.com/oauth2/token',
    defaultScope: '',
    extraAuthParams: { token_access_type: 'offline' },
  },
  box: {
    authUrl: 'https://account.box.com/api/oauth2/authorize',
    tokenUrl: 'https://api.box.com/oauth2/token',
    defaultScope: '',
  },
  pcloud: {
    authUrl: 'https://my.pcloud.com/oauth2/authorize',
    tokenUrl: 'https://api.pcloud.com/oauth2_token',
    defaultScope: '',
  },
};

export function buildCustomOAuthUrl(params: {
  providerId: string;
  clientId: string;
  redirectUri: string;
  scope?: string;
}): string {
  const cfg = CUSTOM_OAUTH_MAP[params.providerId];
  if (!cfg) {
    throw new AppError('Provedor não suporta geração direta de URL OAuth.', 400, 'OAUTH_UNSUPPORTED');
  }
  const url = new URL(cfg.authUrl);
  url.searchParams.set('client_id', params.clientId.trim());
  url.searchParams.set('redirect_uri', params.redirectUri.trim());
  url.searchParams.set('response_type', 'code');
  const scope = params.scope?.trim() || cfg.defaultScope;
  if (scope) {
    url.searchParams.set('scope', scope);
  }
  if (cfg.extraAuthParams) {
    for (const [k, v] of Object.entries(cfg.extraAuthParams)) {
      url.searchParams.set(k, v);
    }
  }
  return url.toString();
}

export async function exchangeCustomOAuthCode(params: {
  providerId: string;
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
}): Promise<string> {
  const cfg = CUSTOM_OAUTH_MAP[params.providerId];
  if (!cfg) {
    throw new AppError('Provedor não suporta troca de código OAuth.', 400, 'OAUTH_UNSUPPORTED');
  }

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code.trim(),
    client_id: params.clientId.trim(),
    client_secret: params.clientSecret.trim(),
    redirect_uri: params.redirectUri.trim(),
  });

  const res = await fetch(cfg.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || !data.access_token) {
    const errDesc =
      typeof data.error_description === 'string'
        ? data.error_description
        : typeof data.error === 'string'
          ? data.error
          : 'Falha ao trocar código de autorização.';
    throw new AppError(errDesc, 400, 'OAUTH_EXCHANGE_FAILED');
  }

  const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : 3600;
  const expiryIso = new Date(Date.now() + expiresIn * 1000).toISOString();

  const rcloneToken = {
    access_token: String(data.access_token),
    token_type: typeof data.token_type === 'string' ? data.token_type : 'Bearer',
    ...(data.refresh_token ? { refresh_token: String(data.refresh_token) } : {}),
    expiry: expiryIso,
  };

  return JSON.stringify(rcloneToken);
}

export interface ParsedRcloneSection {
  name: string;
  type: string;
  parameters: Record<string, string>;
}

/**
 * Parses an INI-format rclone.conf file safely into individual remote entries.
 */
export function parseRcloneConf(content: string): ParsedRcloneSection[] {
  const sections: ParsedRcloneSection[] = [];
  let currentName: string | null = null;
  let currentParams: Record<string, string> = {};

  const flush = () => {
    if (!currentName) return;
    const { type, ...rest } = currentParams;
    if (type) {
      sections.push({
        name: currentName,
        type,
        parameters: rest,
      });
    }
    currentName = null;
    currentParams = {};
  };

  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;

    const sectionMatch = line.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      flush();
      currentName = sectionMatch[1].trim();
      continue;
    }

    if (currentName) {
      const eqIdx = line.indexOf('=');
      if (eqIdx > 0) {
        const key = line.slice(0, eqIdx).trim();
        const value = line.slice(eqIdx + 1).trim();
        if (key) {
          currentParams[key] = value;
        }
      }
    }
  }
  flush();

  return sections;
}

/**
 * Automatically discovers OneDrive `drive_id` and `drive_type` using the
 * Microsoft Graph API so headless `config/create` works without interactive `rclone config`.
 */
export async function discoverOneDriveDrive(
  tokenJson: string,
  preferredDriveType?: string,
  region = 'global'
): Promise<{ driveId: string; driveType: string }> {
  let accessToken = '';
  try {
    const parsed = JSON.parse(tokenJson) as { access_token?: string };
    accessToken = parsed.access_token || '';
  } catch {
    throw new AppError('Token OAuth do OneDrive inválido.', 400, 'INVALID_OAUTH_TOKEN');
  }

  if (!accessToken) {
    throw new AppError('Token OAuth do OneDrive sem access_token.', 400, 'INVALID_OAUTH_TOKEN');
  }

  const graphHosts: Record<string, string> = {
    global: 'https://graph.microsoft.com',
    us: 'https://graph.microsoft.us',
    de: 'https://graph.microsoft.de',
    cn: 'https://microsoftgraph.chinacloudapi.cn',
  };
  const baseUrl = graphHosts[region] || graphHosts.global;
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json',
  };

  // 1. Try primary /v1.0/me/drive (works for personal & standard OneDrive for Business)
  const meDriveRes = await fetch(`${baseUrl}/v1.0/me/drive`, {
    headers,
    signal: AbortSignal.timeout(15_000),
  });

  if (meDriveRes.ok) {
    const data = (await meDriveRes.json()) as { id?: string; driveType?: string };
    if (data.id) {
      return {
        driveId: String(data.id),
        driveType: data.driveType ? String(data.driveType) : preferredDriveType || 'personal',
      };
    }
  }

  // 2. Fallback to /v1.0/me/drives (lists all drives for Business / SharePoint accounts)
  const drivesRes = await fetch(`${baseUrl}/v1.0/me/drives`, {
    headers,
    signal: AbortSignal.timeout(15_000),
  });

  if (drivesRes.ok) {
    const data = (await drivesRes.json()) as {
      value?: Array<{ id?: string; driveType?: string }>;
    };
    const list = (data.value ?? []).filter((d) => Boolean(d.id));
    if (list.length > 0) {
      const preferred = preferredDriveType
        ? list.find((d) => d.driveType?.toLowerCase() === preferredDriveType.toLowerCase())
        : undefined;
      const chosen = preferred || list[0];
      return {
        driveId: String(chosen.id),
        driveType: chosen.driveType ? String(chosen.driveType) : preferredDriveType || 'personal',
      };
    }
  }

  if (meDriveRes.status === 401 || drivesRes.status === 401) {
    throw new AppError(
      'O token OAuth do OneDrive expirou ou foi recusado pela Microsoft. Execute `rclone authorize "onedrive"` novamente e cole o novo token.',
      401,
      'ONEDRIVE_TOKEN_EXPIRED'
    );
  }

  throw new AppError(
    'Não foi possível descobrir o Drive ID do OneDrive automaticamente. Verifique o token OAuth ou informe o Drive ID manualmente.',
    400,
    'ONEDRIVE_DRIVE_ID_FAILED'
  );
}

/**
 * Automatically detects whether a pCloud OAuth token belongs to the US
 * (`api.pcloud.com`) or EU (`eapi.pcloud.com`) data center to prevent error 2094.
 */
export async function discoverPcloudHostname(
  tokenJson: string,
  preferredHostname = 'api.pcloud.com'
): Promise<string> {
  let accessToken = '';
  try {
    const parsed = JSON.parse(tokenJson) as { access_token?: string };
    accessToken = parsed.access_token || '';
  } catch {
    throw new AppError('Token OAuth do pCloud inválido.', 400, 'INVALID_OAUTH_TOKEN');
  }

  if (!accessToken) {
    throw new AppError('Token OAuth do pCloud sem access_token.', 400, 'INVALID_OAUTH_TOKEN');
  }

  const hosts =
    preferredHostname === 'eapi.pcloud.com'
      ? ['eapi.pcloud.com', 'api.pcloud.com']
      : ['api.pcloud.com', 'eapi.pcloud.com'];

  for (const host of hosts) {
    try {
      const res = await fetch(`https://${host}/userinfo`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { result?: number };
        if (data.result === 0) {
          return host;
        }
      }
    } catch {
      // Try next region host
    }
  }

  throw new AppError(
    'Token OAuth do pCloud rejeitado tanto na região EUA (api.pcloud.com) quanto na Europa (eapi.pcloud.com). Gere um novo token executando `rclone authorize "pcloud"` e cole novamente.',
    401,
    'PCLOUD_INVALID_TOKEN'
  );
}


