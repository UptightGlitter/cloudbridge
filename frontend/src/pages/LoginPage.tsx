import React, { useEffect, useState } from 'react';
import {
  Lock,
  User,
  Sun,
  Moon,
  Globe,
  AlertCircle,
  ArrowLeftRight,
  Shield,
  Zap,
  Layers,
  KeyRound,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useI18n } from '../i18n';
import { api } from '../lib/api';
import type { AuthProvidersInfo } from '../types';
import { Button, Input } from '../components/ui';

export function LoginPage() {
  const { login } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const { t, language, setLanguage } = useI18n();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [providers, setProviders] = useState<AuthProvidersInfo>({
    passwordEnabled: true,
    oidc: { enabled: false, name: 'Pocket ID', loginUrl: '/api/auth/oidc/login' },
  });

  useEffect(() => {
    // Capture SSO redirect errors if present and clean URL
    const params = new URLSearchParams(window.location.search);
    const ssoError = params.get('sso_error');
    if (ssoError) {
      setError(ssoError);
      params.delete('sso_error');
      const nextUrl = params.toString()
        ? `${window.location.pathname}?${params.toString()}`
        : window.location.pathname;
      window.history.replaceState({}, '', nextUrl);
    }

    api
      .getAuthProviders()
      .then((info) => setProviders(info))
      .catch(() => undefined);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao fazer login.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid min-h-screen grid-cols-1 bg-[var(--bg-canvas)] text-[var(--text-primary)] lg:grid-cols-12">
      {/* Left Architectural Spec Panel (breaks generic centered-card AI layout) */}
      <div className="relative hidden flex-col justify-between border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] p-12 lg:col-span-7 lg:flex">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--accent-ink)] text-[var(--accent-ink-fg)]">
            <ArrowLeftRight className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight">CloudBridge</span>
          <span className="ml-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
            RCLONE RC CONSOLE
          </span>
        </div>

        <div className="max-w-lg space-y-8">
          <div className="space-y-3">
            <p className="font-mono text-xs uppercase tracking-widest text-[var(--signal-ok)]">
              Multi-Cloud Control Plane
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-[var(--text-primary)] sm:text-4xl leading-[1.15]">
              Gerencie e transfira dados entre nuvens em velocidade de servidor.
            </h1>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              Interface direta sobre a API RC do rclone — dois painéis com arrastar e soltar, simulação dry-run, telemetria em tempo real e agendamentos cron isolados em Docker.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--border-subtle)] sm:grid-cols-3">
            <div className="bg-[var(--bg-canvas)] p-4">
              <Zap className="mb-2 h-4 w-4 text-[var(--signal-ok)]" />
              <div className="font-mono text-xs font-semibold text-[var(--text-primary)]">Multi-Stream</div>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                Transferências paralelas com buffers ajustáveis por nuvem.
              </p>
            </div>
            <div className="bg-[var(--bg-canvas)] p-4">
              <Layers className="mb-2 h-4 w-4 text-[var(--signal-info)]" />
              <div className="font-mono text-xs font-semibold text-[var(--text-primary)]">15 Provedores</div>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                Drime, OneDrive, pCloud, Google Drive, MEGA, S3, R2 e SFTP.
              </p>
            </div>
            <div className="bg-[var(--bg-canvas)] p-4">
              <Shield className="mb-2 h-4 w-4 text-[var(--signal-warn)]" />
              <div className="font-mono text-xs font-semibold text-[var(--text-primary)]">Zero Exposição</div>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                rclone isolado em rede interna, SSO/OIDC e logs redatados.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between font-mono text-[11px] text-[var(--text-muted)]">
          <span>Docker Self-Hosted</span>
          <span>SSE Real-Time Engine</span>
        </div>
      </div>

      {/* Right Sign-in Column */}
      <div className="relative flex flex-col justify-between p-6 sm:p-12 lg:col-span-5">
        <div className="flex items-center justify-between lg:justify-end">
          <div className="flex items-center gap-2 lg:hidden">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--accent-ink)] text-[var(--accent-ink-fg)]">
              <ArrowLeftRight className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold">CloudBridge</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLanguage(language === 'pt-BR' ? 'en-US' : 'pt-BR')}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 font-mono text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] cursor-pointer"
            >
              <Globe className="h-3.5 w-3.5" />
              {language}
            </button>
            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] cursor-pointer"
            >
              {resolvedTheme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        <div className="mx-auto w-full max-w-sm space-y-6">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
              {t.login.title}
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">{t.login.subtitle}</p>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-md border border-red-500/30 bg-[var(--signal-danger-bg)] px-3 py-2.5 text-xs text-[var(--signal-danger)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {providers.oidc.enabled && (
            <div className="space-y-4">
              <a
                href={providers.oidc.loginUrl}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[var(--accent-ink)] px-4 text-sm font-medium text-[var(--accent-ink-fg)] transition-colors hover:bg-[var(--accent-ink-hover)]"
              >
                <KeyRound className="h-4 w-4" />
                Entrar com {providers.oidc.name}
              </a>

              {providers.passwordEnabled && (
                <div className="relative flex items-center py-1">
                  <div className="flex-1 border-t border-[var(--border-subtle)]" />
                  <span className="px-3 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    ou login local
                  </span>
                  <div className="flex-1 border-t border-[var(--border-subtle)]" />
                </div>
              )}
            </div>
          )}

          {providers.passwordEnabled && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  {t.login.username}
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
                  <Input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    required
                    className="pl-9"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  {t.login.password}
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                    className="pl-9"
                  />
                </div>
              </div>

              <Button
                type="submit"
                variant={providers.oidc.enabled ? 'outline' : 'primary'}
                loading={loading}
                className="h-9 w-full"
              >
                {loading ? t.login.signingIn : t.login.submit}
              </Button>
            </form>
          )}
        </div>

        <div className="text-center font-mono text-[11px] text-[var(--text-muted)] lg:text-right">
          {providers.oidc.enabled
            ? `SSO OIDC (PKCE + JWKS) • ${providers.oidc.name}`
            : 'Protegido com scrypt + bloqueio anti-força bruta'}
        </div>
      </div>
    </div>
  );
}
