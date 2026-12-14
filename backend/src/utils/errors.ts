export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, statusCode = 500, code = 'INTERNAL_ERROR', details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/**
 * Translates raw rclone RC error strings into safe, user-friendly messages
 * without ever echoing credentials, tokens, or internal URLs.
 */
export function translateRcloneError(rawMessage: string, statusCode = 500): AppError {
  const cleaned = sanitizeErrorString(rawMessage);
  const lower = cleaned.toLowerCase();

  if (lower.includes('econnrefused') || lower.includes('fetch failed') || lower.includes('enotfound')) {
    return new AppError(
      'Serviço rclone indisponível no momento. Verifique se o container rclone está ativo.',
      503,
      'RCLONE_UNAVAILABLE'
    );
  }
  if (lower.includes("didn't find section in config file") || lower.includes('not found in config')) {
    return new AppError('Nuvem não encontrada na configuração do rclone.', 404, 'REMOTE_NOT_FOUND');
  }
  if (lower.includes('directory not found') || lower.includes('object not found') || lower.includes('not found')) {
    return new AppError('Arquivo ou pasta não encontrado.', 404, 'PATH_NOT_FOUND');
  }
  if (lower.includes('already exists') || lower.includes('duplicate')) {
    return new AppError('Já existe um arquivo ou pasta com esse nome no destino.', 409, 'ALREADY_EXISTS');
  }
  if (
    lower.includes('invalid_grant') ||
    lower.includes('token expired') ||
    lower.includes('unauthorized') ||
    lower.includes('401') ||
    lower.includes('access denied') ||
    lower.includes('403')
  ) {
    return new AppError(
      'Falha de autenticação ou permissão na nuvem. Verifique as credenciais ou renove o token OAuth.',
      401,
      'CLOUD_AUTH_ERROR'
    );
  }
  if (lower.includes("doesn't support public links") || lower.includes('not implemented') || lower.includes('publiclink')) {
    return new AppError(
      'Este provedor não suporta geração de links públicos via rclone.',
      400,
      'PUBLIC_LINK_UNSUPPORTED'
    );
  }
  if (lower.includes("doesn't support about") || lower.includes('about call failed')) {
    return new AppError('Este provedor não informa cota de armazenamento.', 400, 'ABOUT_UNSUPPORTED');
  }
  if (lower.includes('quota') || lower.includes('storage full') || lower.includes('no space')) {
    return new AppError('Espaço insuficiente na nuvem de destino.', 507, 'QUOTA_EXCEEDED');
  }
  if (lower.includes('rate limit') || lower.includes('429') || lower.includes('too many requests')) {
    return new AppError(
      'O provedor limitou temporariamente as requisições. Tente novamente em instantes.',
      429,
      'PROVIDER_RATE_LIMIT'
    );
  }

  return new AppError(cleaned || 'Erro ao comunicar com o provedor de nuvem.', statusCode >= 400 ? statusCode : 500, 'RCLONE_ERROR');
}

export function sanitizeErrorString(input: string): string {
  return input
    .replace(/("?(?:access_token|refresh_token|token|pass|password|client_secret|secret_access_key|authorization)"?\s*[:=]\s*)"?[^"\s,}]+/gi, '$1[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/Basic\s+[A-Za-z0-9+/]+=*/gi, 'Basic [REDACTED]');
}
