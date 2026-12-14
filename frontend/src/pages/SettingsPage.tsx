import React, { useEffect, useState } from 'react';
import {
  Palette,
  Sliders,
  Shield,
  Server,
  Save,
  KeyRound,
  LogOut,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import type { AppSettings, SessionInfo, SystemInfo } from '../types';
import { useTheme } from '../contexts/ThemeContext';
import { useI18n } from '../i18n';
import { useToast } from '../contexts/ToastContext';
import { formatDateTime } from '../lib/format';
import { Badge, Button, Card, Input, Select, Switch } from '../components/ui';

export function SettingsPage() {
  const { setTheme } = useTheme();
  const { t, language, setLanguage } = useI18n();
  const { toast } = useToast();

  const [settings, setSettings] = useState<AppSettings>({
    theme: 'system',
    language: 'pt-BR',
    defaultTransfers: 4,
    defaultBwlimit: '',
    defaultChecksum: false,
    defaultIgnoreExisting: false,
    maxConcurrentJobs: 2,
  });
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [saving, setSaving] = useState(false);

  // Password change form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);

  const loadAll = async () => {
    try {
      const [setRes, sysRes, sessRes] = await Promise.all([
        api.getSettings(),
        api.getSystemInfo(),
        api.listSessions(),
      ]);
      setSettings(setRes.settings);
      setSystemInfo(sysRes);
      setSessions(sessRes.sessions);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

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
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          {t.settings.title}
        </h1>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{t.settings.subtitle}</p>
      </div>

      {/* Appearance & Defaults Form */}
      <form onSubmit={handleSaveSettings} className="space-y-6">
        <Card className="p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Palette className="h-4 w-4 text-blue-600" />
            {t.settings.appearance}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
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
                <option value="system">{t.settings.themeSystem}</option>
                <option value="light">{t.settings.themeLight}</option>
                <option value="dark">{t.settings.themeDark}</option>
              </Select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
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

        <Card className="p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Sliders className="h-4 w-4 text-blue-600" />
            {t.settings.defaults}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.transfer.parallelTransfers}
              </label>
              <Input
                type="number"
                min={1}
                max={32}
                value={settings.defaultTransfers}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, defaultTransfers: Number(e.target.value) || 4 }))
                }
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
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
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Limite de banda padrão
              </label>
              <Input
                value={settings.defaultBwlimit}
                onChange={(e) => setSettings((s) => ({ ...s, defaultBwlimit: e.target.value }))}
                placeholder="Ex: 20M (vazio = ilimitado)"
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
              <span>{t.transfer.ignoreExisting}</span>
              <Switch
                checked={settings.defaultIgnoreExisting}
                onChange={(v) => setSettings((s) => ({ ...s, defaultIgnoreExisting: v }))}
              />
            </label>
            <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
              <span>{t.transfer.checksum}</span>
              <Switch
                checked={settings.defaultChecksum}
                onChange={(v) => setSettings((s) => ({ ...s, defaultChecksum: v }))}
              />
            </label>
          </div>

          <div className="flex justify-end pt-2">
            <Button type="submit" loading={saving}>
              <Save className="h-4 w-4" />
              {t.common.save}
            </Button>
          </div>
        </Card>
      </form>

      {/* Account Security */}
      <Card className="p-5 space-y-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <Shield className="h-4 w-4 text-blue-600" />
          {t.settings.security}
        </div>

        <form onSubmit={handleChangePassword} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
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
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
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
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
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
              <KeyRound className="h-4 w-4" />
              {t.settings.changePassword}
            </Button>
          </div>
        </form>

        {/* Active Sessions */}
        <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t.settings.sessions} ({sessions.length})
            </span>
            {sessions.length > 1 && (
              <Button size="xs" variant="outline" onClick={() => void handleRevokeOthers()}>
                <LogOut className="h-3.5 w-3.5" />
                {t.settings.revokeOthers}
              </Button>
            )}
          </div>
          <div className="space-y-2">
            {sessions.map((sess) => (
              <div
                key={sess.id}
                className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/60"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                      {sess.ipAddress || 'IP desconhecido'}
                    </span>
                    {sess.current && <Badge variant="green">Atual</Badge>}
                  </div>
                  <div className="truncate text-[11px] text-slate-500">{sess.userAgent || '—'}</div>
                </div>
                <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">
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
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Server className="h-4 w-4 text-blue-600" />
            {t.settings.system}
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
              <div className="text-slate-500">Status rclone RC</div>
              <div className="mt-1 flex items-center gap-1.5 font-semibold">
                {systemInfo.rcloneConnected ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Conectado
                  </>
                ) : (
                  <>
                    <XCircle className="h-4 w-4 text-red-500" />
                    Offline
                  </>
                )}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
              <div className="text-slate-500">Versão rclone</div>
              <div className="mt-1 font-mono font-semibold">{systemInfo.rcloneVersion || '—'}</div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
              <div className="text-slate-500">Fuso horário</div>
              <div className="mt-1 font-mono font-semibold">{systemInfo.timezone}</div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
              <div className="text-slate-500">Nuvens conectadas</div>
              <div className="mt-1 font-semibold tabular-nums">{systemInfo.remotesCount}</div>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
