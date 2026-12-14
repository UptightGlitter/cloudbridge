import React, { useEffect, useState } from 'react';
import {
  Cloud,
  Copy,
  Check,
  KeyRound,
  ExternalLink,
  Terminal,
  ChevronLeft,
  ShieldCheck,
  Server,
  HardDrive,
  Database,
} from 'lucide-react';
import { api } from '../../lib/api';
import type { ProviderDefinition, RemoteInfo } from '../../types';
import { Button, Input, Modal, Select, Switch, Textarea, Badge } from '../ui';
import { useToast } from '../../contexts/ToastContext';
import { cn } from '../../lib/utils';

interface RemoteWizardModalProps {
  open: boolean;
  onClose: () => void;
  providers: ProviderDefinition[];
  editingRemote?: RemoteInfo | null;
  onSaved: () => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  all: 'Todos',
  cloud: 'Nuvens Pessoais',
  s3: 'S3 e Object Storage',
  protocol: 'FTP / SFTP / WebDAV',
  local: 'Local',
};

export function RemoteWizardModal({
  open,
  onClose,
  providers,
  editingRemote,
  onSaved,
}: RemoteWizardModalProps) {
  const { toast } = useToast();
  const isEdit = Boolean(editingRemote);

  const [step, setStep] = useState<'provider' | 'config'>(isEdit ? 'config' : 'provider');
  const [category, setCategory] = useState<string>('all');
  const [selectedProvider, setSelectedProvider] = useState<ProviderDefinition | null>(null);
  const [name, setName] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  // Headless OAuth custom client helper state
  const [oauthTab, setOauthTab] = useState<'authorize' | 'custom'>('authorize');
  const [redirectUri, setRedirectUri] = useState('http://localhost:53682/');
  const [authUrl, setAuthUrl] = useState('');
  const [authCode, setAuthCode] = useState('');
  const [exchanging, setExchanging] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCopiedCmd(false);
    setAuthUrl('');
    setAuthCode('');
    setOauthTab('authorize');

    if (editingRemote) {
      const matched =
        providers.find(
          (p) =>
            p.rcloneType === editingRemote.type &&
            (!p.defaultParams?.provider ||
              p.defaultParams.provider.toLowerCase() === editingRemote.provider.toLowerCase())
        ) ||
        providers.find((p) => p.rcloneType === editingRemote.type) ||
        providers[0];
      setSelectedProvider(matched || null);
      setName(editingRemote.name);
      const initial: Record<string, string> = { ...editingRemote.safeParams };
      setValues(initial);
      setStep('config');
    } else {
      setSelectedProvider(null);
      setName('');
      setValues({});
      setStep('provider');
      setCategory('all');
    }
  }, [open, editingRemote, providers]);

  const handleChooseProvider = (provider: ProviderDefinition) => {
    setSelectedProvider(provider);
    const defaults: Record<string, string> = {};
    for (const f of provider.fields) {
      if (f.defaultValue !== undefined) defaults[f.key] = f.defaultValue;
    }
    setValues(defaults);
    if (!name) {
      setName(provider.id === 'drive' ? 'google-drive' : provider.id);
    }
    setStep('config');
  };

  const handleCopyCommand = async (cmd: string) => {
    await navigator.clipboard.writeText(cmd);
    setCopiedCmd(true);
    toast({ title: 'Comando copiado!', variant: 'success' });
    setTimeout(() => setCopiedCmd(false), 2000);
  };

  const handleGenerateOAuthUrl = async () => {
    if (!selectedProvider) return;
    if (!values.client_id) {
      toast({ title: 'Informe o Client ID primeiro.', variant: 'warning' });
      return;
    }
    try {
      const res = await api.buildOAuthUrl({
        providerId: selectedProvider.id,
        clientId: values.client_id,
        redirectUri,
      });
      setAuthUrl(res.url);
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao gerar URL.', variant: 'error' });
    }
  };

  const handleExchangeCode = async () => {
    if (!selectedProvider) return;
    if (!values.client_id || !values.client_secret || !authCode.trim()) {
      toast({ title: 'Preencha Client ID, Client Secret e o código de autorização.', variant: 'warning' });
      return;
    }
    setExchanging(true);
    try {
      const res = await api.exchangeOAuthCode({
        providerId: selectedProvider.id,
        clientId: values.client_id,
        clientSecret: values.client_secret,
        code: authCode.trim(),
        redirectUri,
      });
      setValues((prev) => ({ ...prev, token: res.token }));
      toast({ title: 'Token OAuth obtido e preenchido automaticamente!', variant: 'success' });
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao trocar código.', variant: 'error' });
    } finally {
      setExchanging(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProvider) return;
    setSaving(true);
    try {
      if (isEdit && editingRemote) {
        await api.updateRemote(editingRemote.name, values);
        toast({ title: `Nuvem "${editingRemote.name}" atualizada!`, variant: 'success' });
      } else {
        await api.createRemote(name.trim(), selectedProvider.id, values);
        toast({ title: `Nuvem "${name.trim()}" adicionada com sucesso!`, variant: 'success' });
      }
      onSaved();
      onClose();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : 'Erro ao salvar nuvem.', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const filteredProviders =
    category === 'all' ? providers : providers.filter((p) => p.category === category);

  const CategoryIcon = ({ cat }: { cat: string }) => {
    if (cat === 's3') return <Database className="h-4 w-4" />;
    if (cat === 'protocol') return <Server className="h-4 w-4" />;
    if (cat === 'local') return <HardDrive className="h-4 w-4" />;
    return <Cloud className="h-4 w-4" />;
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={
        isEdit
          ? `Editar nuvem: ${editingRemote?.name}`
          : step === 'provider'
            ? 'Adicionar Nova Nuvem — Escolha o Provedor'
            : `Configurar ${selectedProvider?.name || ''}`
      }
      description={
        step === 'provider'
          ? 'Selecione o serviço de armazenamento que deseja conectar ao CloudBridge.'
          : selectedProvider?.description
      }
      footer={
        step === 'config' ? (
          <div className="flex w-full items-center justify-between">
            {!isEdit ? (
              <Button variant="ghost" onClick={() => setStep('provider')}>
                <ChevronLeft className="h-4 w-4" />
                Trocar provedor
              </Button>
            ) : (
              <div />
            )}
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" form="remote-config-form" loading={saving}>
                {isEdit ? 'Salvar alterações' : 'Conectar nuvem'}
              </Button>
            </div>
          </div>
        ) : undefined
      }
    >
      {step === 'provider' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCategory(key)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  category === key
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {filteredProviders.map((provider) => (
              <button
                key={provider.id}
                type="button"
                onClick={() => handleChooseProvider(provider)}
                className="group flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-left transition-all hover:border-blue-400 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-blue-500 cursor-pointer"
              >
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
                  style={{ backgroundColor: provider.color }}
                >
                  <CategoryIcon cat={provider.category} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 group-hover:text-blue-600 dark:text-slate-100 dark:group-hover:text-blue-400">
                      {provider.name}
                    </span>
                    {provider.oauth && <Badge variant="blue">OAuth</Badge>}
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                    {provider.description}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      ) : (
        selectedProvider && (
          <form id="remote-config-form" onSubmit={handleSave} className="space-y-4">
            {!isEdit && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nome da Nuvem *
                </label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="ex: meu-gdrive, backup-s3"
                  pattern="^[a-zA-Z0-9._-]+$"
                  required
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Use apenas letras, números, hífen (-), ponto (.) ou sublinhado (_), sem espaços.
                </p>
              </div>
            )}

            {/* Headless Docker OAuth Assistant */}
            {selectedProvider.oauth && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 dark:border-blue-900/60 dark:bg-blue-950/30">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-blue-900 dark:text-blue-200">
                    <KeyRound className="h-4 w-4" />
                    Autorização OAuth em Servidor Docker (Headless)
                  </div>
                  {selectedProvider.supportsCustomOAuthUrl && (
                    <div className="flex rounded-lg bg-white/80 p-0.5 text-[11px] dark:bg-slate-900">
                      <button
                        type="button"
                        onClick={() => setOauthTab('authorize')}
                        className={cn(
                          'rounded-md px-2 py-1 font-medium cursor-pointer',
                          oauthTab === 'authorize'
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-600 dark:text-slate-300'
                        )}
                      >
                        Via rclone authorize
                      </button>
                      <button
                        type="button"
                        onClick={() => setOauthTab('custom')}
                        className={cn(
                          'rounded-md px-2 py-1 font-medium cursor-pointer',
                          oauthTab === 'custom'
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-600 dark:text-slate-300'
                        )}
                      >
                        URL OAuth Própria
                      </button>
                    </div>
                  )}
                </div>

                {oauthTab === 'authorize' ? (
                  <div className="space-y-2 text-xs text-blue-900/85 dark:text-blue-200/85">
                    <p>
                      Como o Docker roda sem navegador local, execute o comando abaixo em qualquer
                      computador com o rclone instalado, faça login no navegador e cole o{' '}
                      <strong>Token JSON</strong> gerado no campo abaixo:
                    </p>
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-900 px-3 py-2 font-mono text-xs text-emerald-300">
                      <span className="flex items-center gap-2 truncate">
                        <Terminal className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        {selectedProvider.oauthAuthorizeCmd}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyCommand(selectedProvider.oauthAuthorizeCmd || '')
                        }
                        className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-[11px] text-white hover:bg-slate-700 cursor-pointer"
                      >
                        {copiedCmd ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedCmd ? 'Copiado' : 'Copiar'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5 text-xs text-blue-900/90 dark:text-blue-200">
                    <p>
                      Se você tem seu próprio <strong>Client ID</strong> e{' '}
                      <strong>Client Secret</strong>, preencha-os abaixo, gere a URL de autorização e
                      cole o código retornado:
                    </p>
                    <div className="flex gap-2">
                      <Input
                        value={redirectUri}
                        onChange={(e) => setRedirectUri(e.target.value)}
                        placeholder="Redirect URI (ex: http://localhost:53682/)"
                        className="h-8 text-xs"
                      />
                      <Button type="button" size="sm" onClick={() => void handleGenerateOAuthUrl()}>
                        Gerar URL
                      </Button>
                    </div>
                    {authUrl && (
                      <div className="space-y-2 rounded-lg border border-blue-200 bg-white p-2.5 dark:border-blue-900 dark:bg-slate-900">
                        <a
                          href={authUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 font-medium text-blue-600 hover:underline dark:text-blue-400"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          1. Abrir página de autorização no navegador
                        </a>
                        <div className="flex gap-2">
                          <Input
                            value={authCode}
                            onChange={(e) => setAuthCode(e.target.value)}
                            placeholder="2. Cole aqui o parâmetro ?code=... retornado"
                            className="h-8 text-xs"
                          />
                          <Button
                            type="button"
                            size="sm"
                            loading={exchanging}
                            onClick={() => void handleExchangeCode()}
                          >
                            Trocar por Token
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Dynamic Provider Fields */}
            <div className="space-y-3.5">
              {selectedProvider.fields.map((field) => {
                const isAlreadyConfiguredSecret =
                  isEdit && editingRemote?.configuredSecrets.includes(field.key);
                const val = values[field.key] ?? '';

                return (
                  <div key={field.key}>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        {field.label} {field.required && !isAlreadyConfiguredSecret ? '*' : ''}
                      </label>
                      {isAlreadyConfiguredSecret && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Configurado (deixe em branco para manter)
                        </span>
                      )}
                    </div>

                    {field.type === 'select' ? (
                      <Select
                        value={val || field.defaultValue || ''}
                        onChange={(e) => setValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                      >
                        {field.options?.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </Select>
                    ) : field.type === 'boolean' ? (
                      <div className="flex items-center gap-2.5 pt-1">
                        <Switch
                          checked={val === 'true'}
                          onChange={(checked) =>
                            setValues((prev) => ({ ...prev, [field.key]: checked ? 'true' : 'false' }))
                          }
                        />
                        <span className="text-xs text-slate-500">
                          {val === 'true' ? 'Ativado' : 'Desativado'}
                        </span>
                      </div>
                    ) : field.type === 'textarea' ? (
                      <Textarea
                        value={val}
                        onChange={(e) => setValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                        placeholder={
                          isAlreadyConfiguredSecret
                            ? '•••••••• (cole um novo valor apenas se desejar substituir)'
                            : field.placeholder
                        }
                        required={Boolean(field.required && !isAlreadyConfiguredSecret)}
                        className="font-mono text-xs"
                      />
                    ) : (
                      <Input
                        type={field.type === 'password' ? 'password' : field.type === 'number' ? 'number' : 'text'}
                        value={val}
                        onChange={(e) => setValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                        placeholder={
                          isAlreadyConfiguredSecret
                            ? '•••••••• (deixe em branco para manter)'
                            : field.placeholder
                        }
                        required={Boolean(field.required && !isAlreadyConfiguredSecret)}
                        autoComplete="off"
                      />
                    )}

                    {field.help && (
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{field.help}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </form>
        )
      )}
    </Modal>
  );
}
