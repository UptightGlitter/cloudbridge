import React, { useEffect, useState } from 'react';
import {
  Palette,
  Sliders,
  Shield,
  Server,
  Save,
  KeyRound,
  LogOut,
  Zap,
  Gauge,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../lib/api';
import type { AppSettings, AuthProvidersInfo, SessionInfo, SystemInfo } from '../types';
import { useTheme } from '../contexts/ThemeContext';
import { useI18n } from '../i18n';
import { useToast } from '../contexts/ToastContext';
import { formatDateTime } from '../lib/format';
import { Badge, Button, Card, Input, Select, StatusDot, Switch } from '../components/ui';
import { cn } from '../lib/utils';

const SPEED_PRESETS = [
  {
    id: 'safe',
    label: 'Conservador (MEGA / Drive)',
    desc: '4 transfers · 4 checkers · evita rate-limit (429 / EAGAIN)',
    icon: ShieldCheck,
    values: {
      defaultTransfers: 4,
      defaultCheckers: 4,
      defaultBufferSizeMb: 32,
      defaultMultiThreadStreams: 0,
      defaultOrderBy: 'size,mixed,50',
      defaultFastList: false,
    },
  },
  {
    id: 'balanced',
    label: 'Otimizado Nuvem (Padrão)',
    desc: '8 transfers · 8 checkers · multi-thread 0 · size,mixed,50',
    icon: Gauge,
    values: {
      defaultTransfers: 8,
      defaultCheckers: 8,
      defaultBufferSizeMb: 64,
      defaultMultiThreadStreams: 0,
      defaultOrderBy: 'size,mixed,50',
      defaultFastList: true,
    },
  },
  {
    id: 'turbo',
    label: 'Turbo Storage (S3 / pCloud)',
    desc: '12 transfers · 12 checkers · máximo paralelismo sem 429',
    icon: Zap,
    values: {
      defaultTransfers: 12,
      defaultCheckers: 12,
      defaultBufferSizeMb: 64,
      defaultMultiThreadStreams: 0,
      defaultOrderBy: 'size,mixed,50',
      defaultFastList: true,
    },
  },
] as const;

export function SettingsPage() {
  const { setTheme } = useTheme();
  const { t, language, setLanguage } = useI18n();
  const { toast } = useToast();

  const [settings, setSettings] = useState<AppSettings>({
    theme: 'dark',
    language: 'pt-BR',
    defaultTransfers: 8,
    defaultCheckers: 8,
    defaultBufferSizeMb: 64,
    defaultMultiThreadStreams: 0,
    defaultOrderBy: 'size,mixed,50',
    defaultFastList: true,
    defaultBwlimit: '',
    defaultChecksum: false,
    defaultIgnoreExisting: false,
    maxConcurrentJobs: 2,
    disablePasswordLogin: false,
  });
  const [authProviders, setAuthProviders] = useState<AuthProvidersInfo | null>(null);
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);

  const loadAll = async () => {
    try {
      const [setRes, sysRes, sessRes, provRes] = await Promise.all([
        api.getSettings(),
        api.getSystemInfo(),
        api.listSessions(),
        api.getAuthProviders(),
      ]);
      setSettings(setRes.settings);
      setSystemInfo(sysRes);
      setSessions(sessRes.sessions);
      setAuthProviders(provRes);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleToggleDisablePassword = async (disable: boolean) => {
    try {
      const res = await api.updateSettings({ disablePasswordLogin: disable });
      setSettings(res.settings);
      const provRes = await api.getAuthProviders();
      setAuthProviders(provRes);
      toast({
        title: disable
          ? `Login por senha desativado (somente ${provRes.oidc.name}).`
          : 'Login por usuário e senha reativado.',
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Erro ao atualizar configuração de login.',
        variant: 'error',
      });
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateSettings(settings);
      setSettings(res.settings);
      setTheme(res.settings.theme);
      setLanguage(res.settings.language);
      toast({ title: t.settings.saved, variant: 'success' });
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao salvar.', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast({ title: 'As senhas não conferem.', variant: 'warning' });
      return;
    }
    setChangingPass(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast({ title: 'Senha alterada com sucesso!', variant: 'success' });
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao alterar senha.', variant: 'error' });
    } finally {
      setChangingPass(false);
    }
  };

  const handleRevokeOthers = async () => {
    try {
      const res = await api.revokeOtherSessions();
      toast({ title: `${res.revoked} outra(s) sessão(ões) encerrada(s).`, variant: 'info' });
      await loadAll();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao encerrar sessões.', variant: 'error' });
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
          {t.settings.title}
        </h1>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{t.settings.subtitle}</p>
      </div>

      <form onSubmit={handleSaveSettings} className="space-y-5">
        {/* Appearance & Language */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] font-mono">
            <Palette className="h-3.5 w-3.5" />
            {t.settings.appearance}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                {t.settings.theme}
              </label>
              <Select
                value={settings.theme}
                onChange={(e) => {
                  const next = e.target.value as AppSettings['theme'];
                  setSettings((s) => ({ ...s, theme: next }));
                  setTheme(next);
                }}
              >
                <option value="dark">{t.settings.themeDark}</option>
                <option value="light">{t.settings.themeLight}</option>
                <option value="system">{t.settings.themeSystem}</option>
              </Select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                {t.settings.language}
              </label>
              <Select
                value={settings.language}
                onChange={(e) => {
                  const next = e.target.value as AppSettings['language'];
                  setSettings((s) => ({ ...s, language: next }));
                  setLanguage(next);
                }}
              >
                <option value="pt-BR">Português (Brasil)</option>
                <option value="en-US">English (US)</option>
              </Select>
            </div>
          </div>
        </Card>

        {/* High-Performance Transfer Engine */}
        <Card className="p-5 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <Sliders className="h-3.5 w-3.5" />
              Engine de Transferência (Performance VPS)
            </div>
            <Badge variant="green" className="font-mono">
              {settings.defaultTransfers}x · {settings.defaultBufferSizeMb}MB RAM/stream
            </Badge>
          </div>

          {/* 1-click Speed Presets */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {SPEED_PRESETS.map((preset) => {
              const Icon = preset.icon;
              const isActive =
                settings.defaultTransfers === preset.values.defaultTransfers &&
                settings.defaultBufferSizeMb === preset.values.defaultBufferSizeMb &&
                settings.defaultMultiThreadStreams === preset.values.defaultMultiThreadStreams;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, ...preset.values }))}
                  className={cn(
                    'flex flex-col items-start rounded-md border p-3 text-left transition-colors cursor-pointer',
                    isActive
                      ? 'border-emerald-500/60 bg-[var(--signal-ok-bg)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                  )}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <Icon className={cn('h-3.5 w-3.5', isActive ? 'text-[var(--signal-ok)]' : 'text-[var(--text-muted)]')} />
                    {preset.label}
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-[var(--text-muted)]">{preset.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Transferências paralelas
              </label>
              <Input
                type="number"
                min={1}
                max={64}
                value={settings.defaultTransfers}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, defaultTransfers: Number(e.target.value) || 8 }))
                }
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Checkers paralelos
              </label>
              <Input
                type="number"
                min={1}
                max={64}
                value={settings.defaultCheckers}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, defaultCheckers: Number(e.target.value) || 16 }))
                }
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Buffer por arquivo (MB)
              </label>
              <Input
                type="number"
                min={4}
                max={512}
                value={settings.defaultBufferSizeMb}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, defaultBufferSizeMb: Number(e.target.value) || 64 }))
                }
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Multi-thread streams
              </label>
              <Input
                type="number"
                min={0}
                max={32}
                value={settings.defaultMultiThreadStreams}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    defaultMultiThreadStreams: Number(e.target.value) || 0,
                  }))
                }
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                {t.settings.maxConcurrentJobs}
              </label>
              <Input
                type="number"
                min={1}
                max={10}
                value={settings.maxConcurrentJobs}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, maxConcurrentJobs: Number(e.target.value) || 2 }))
                }
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Ordenação (--order-by)
              </label>
              <Input
                value={settings.defaultOrderBy}
                onChange={(e) => setSettings((s) => ({ ...s, defaultOrderBy: e.target.value }))}
                placeholder="size,mixed,50"
                className="font-mono text-xs"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Limite de banda padrão
              </label>
              <Input
                value={settings.defaultBwlimit}
                onChange={(e) => setSettings((s) => ({ ...s, defaultBwlimit: e.target.value }))}
                placeholder="Vazio = ilimitado"
              />
            </div>
          </div>

          <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
            <label className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Usar --fast-list (listagem em memória, muito mais rápida em pastas grandes)</span>
              <Switch
                checked={settings.defaultFastList}
                onChange={(v) => setSettings((s) => ({ ...s, defaultFastList: v }))}
              />
            </label>
            <label className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>{t.transfer.ignoreExisting}</span>
              <Switch
                checked={settings.defaultIgnoreExisting}
                onChange={(v) => setSettings((s) => ({ ...s, defaultIgnoreExisting: v }))}
              />
            </label>
            <label className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>{t.transfer.checksum}</span>
              <Switch
                checked={settings.defaultChecksum}
                onChange={(v) => setSettings((s) => ({ ...s, defaultChecksum: v }))}
              />
            </label>
          </div>

          <div className="flex justify-end pt-1">
            <Button type="submit" size="sm" loading={saving}>
              <Save className="h-3.5 w-3.5" />
              {t.common.save}
            </Button>
          </div>
        </Card>
      </form>

      {/* Account Security */}
      <Card className="p-5 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <Shield className="h-3.5 w-3.5" />
            {t.settings.security}
          </div>
          {authProviders?.oidc.enabled ? (
            <Badge variant="green">
              <StatusDot state="ok" />
              SSO Ativo: {authProviders.oidc.name}
            </Badge>
          ) : (
            <Badge variant="neutral">SSO / OIDC não configurado</Badge>
          )}
        </div>

        {/* SSO / Pocket ID Password Login Control */}
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Desativar login por usuário e senha (somente {authProviders?.oidc.name || 'SSO'})
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                {authProviders?.oidc.enabled
                  ? authProviders.passwordLockedByEnv
                    ? 'Bloqueado via variável de ambiente OIDC_DISABLE_PASSWORD_LOGIN=true.'
                    : `Quando ativado, o formulário local é ocultado e a API /api/auth/login recusa senhas — apenas ${authProviders.oidc.name} funciona.`
                  : 'Configure OIDC_ISSUER_URL e OIDC_CLIENT_ID no .env/docker-compose.yml para habilitar esta opção.'}
              </p>
            </div>
            <Switch
              checked={Boolean(authProviders?.oidc.enabled && !authProviders.passwordEnabled)}
              disabled={!authProviders?.oidc.enabled || Boolean(authProviders?.passwordLockedByEnv)}
              onChange={(checked) => void handleToggleDisablePassword(checked)}
            />
          </div>
        </div>

        {authProviders?.passwordEnabled !== false && (
          <form onSubmit={handleChangePassword} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.settings.currentPassword}
              </label>
              <Input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.settings.newPassword}
              </label>
              <Input
                type="password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                {t.settings.confirmPassword}
              </label>
              <Input
                type="password"
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>
            <div className="sm:col-span-3 flex justify-end">
              <Button type="submit" variant="outline" size="sm" loading={changingPass}>
                <KeyRound className="h-3.5 w-3.5" />
                {t.settings.changePassword}
              </Button>
            </div>
          </form>
        )}

        <div className="border-t border-[var(--border-subtle)] pt-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              {t.settings.sessions} ({sessions.length})
            </span>
            {sessions.length > 1 && (
              <Button size="xs" variant="outline" onClick={() => void handleRevokeOthers()}>
                <LogOut className="h-3.5 w-3.5" />
                {t.settings.revokeOthers}
              </Button>
            )}
          </div>
          <div className="space-y-1.5">
            {sessions.map((sess) => (
              <div
                key={sess.id}
                className="flex items-center justify-between gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium text-[var(--text-primary)]">
                      {sess.ipAddress || 'IP desconhecido'}
                    </span>
                    {sess.current && <Badge variant="green">Atual</Badge>}
                  </div>
                  <div className="truncate text-[11px] text-[var(--text-muted)]">{sess.userAgent || '—'}</div>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                  {formatDateTime(sess.lastSeenAt, language)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </Card>

      {/* System Status */}
      {systemInfo && (
        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <Server className="h-3.5 w-3.5" />
            {t.settings.system}
          </div>
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--border-subtle)] text-xs sm:grid-cols-4">
            <div className="bg-[var(--bg-canvas)] p-3">
              <div className="font-mono text-[10px] uppercase text-[var(--text-muted)]">rclone RC</div>
              <div className="mt-1 flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                <StatusDot state={systemInfo.rcloneConnected ? 'ok' : 'error'} />
                {systemInfo.rcloneConnected ? 'Conectado' : 'Offline'}
              </div>
            </div>
            <div className="bg-[var(--bg-canvas)] p-3">
              <div className="font-mono text-[10px] uppercase text-[var(--text-muted)]">Versão rclone</div>
              <div className="mt-1 font-mono font-semibold text-[var(--text-primary)]">
                {systemInfo.rcloneVersion || '—'}
              </div>
            </div>
            <div className="bg-[var(--bg-canvas)] p-3">
              <div className="font-mono text-[10px] uppercase text-[var(--text-muted)]">Timezone</div>
              <div className="mt-1 font-mono font-semibold text-[var(--text-primary)]">
                {systemInfo.timezone}
              </div>
            </div>
            <div className="bg-[var(--bg-canvas)] p-3">
              <div className="font-mono text-[10px] uppercase text-[var(--text-muted)]">Nuvens</div>
              <div className="mt-1 font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                {systemInfo.remotesCount}
              </div>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
