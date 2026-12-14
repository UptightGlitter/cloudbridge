# CloudBridge — Interface Web Multi-Nuvem para rclone

**CloudBridge** é um aplicativo web moderno e pronto para Docker que funciona como uma interface gráfica completa para o **rclone** — semelhante ao MultCloud e ao RiceDrive — permitindo gerenciar arquivos em várias nuvens e transferir dados entre elas sem usar linha de comando.

---

## Principais Recursos

- **Gerenciador de Nuvens (Remotes):** assistente visual para 15 provedores (Google Drive, OneDrive, Dropbox, **Drime**, MEGA, pCloud, Box, Amazon S3, Backblaze B2, Wasabi, Cloudflare R2, FTP/FTPS, SFTP, WebDAV e Local), fluxo OAuth para servidores Docker *headless*, monitoramento de espaço usado/livre/total (`operations/about`), teste de conexão e importação de `rclone.conf`.
- **Explorador de Arquivos Completo:** breadcrumb, lista e grade, ordenação, filtro rápido e busca recursiva em subpastas, upload (com arrastar e soltar do computador e barra de progresso), download, nova pasta, renomear, copiar, mover, excluir com confirmação, link público, seleção múltipla (checkbox, `Shift+clique`, `Ctrl+A`, `F2`, `Delete`), menu de contexto com botão direito e pré-visualização inline de imagens, vídeo, áudio, PDF e texto/código.
- **Transferência entre Nuvens (Dois Painéis + Assistente):** modo lado a lado com arrastar e soltar entre nuvens, botões rápidos de direção, assistente para **Copiar**, **Mover**, **Sincronizar** (com aviso claro de exclusão) e **Espelhar**, opções avançadas amigáveis (transferências paralelas, limite de banda, filtros de inclusão/exclusão, ignorar existentes, checksum) e **Simulação (Dry-Run)** antes de executar.
- **Fila e Monitor em Tempo Real (SSE):** acompanhamento ao vivo de progresso (%), velocidade, tempo restante (ETA), arquivos transferidos, log de erros expansível, cancelamento (`job/stopgroup`), retentativa e notificações toast.
- **Agendamentos Recorrentes:** construtor visual (diária, semanal ou cron personalizado com prévia das próximas execuções) e histórico de execuções.
- **Segurança:** login com senha com hash `scrypt`, sessões HTTP-only assinadas, proteção contra força bruta com bloqueio progressivo, `rclone rcd` isolado na rede interna do Docker (nunca exposto externamente) e redação rigorosa de credenciais/tokens nos logs e respostas da API.
- **Extras:** tema claro/escuro/sistema, idioma `pt-BR` com estrutura i18n (`en-US` incluído) e instalável como **PWA**.

---

## Arquitetura

```
  Navegador (React + Vite + Tailwind CSS + PWA)
        │  HTTPS / HTTP (porta 8080 ou proxy reverso)
        ▼
  ┌──────────────────────────────────────────────────────────┐
  │  Container `app` (Node.js 22 + TypeScript + Fastify)     │
  │  • Serve SPA + API REST + SSE (/api/events)              │
  │  • SQLite persistente em /data/cloudbridge.db            │
  │  • Autenticação, fila, agendador cron, proxy streaming   │
  └─────────────────────────┬────────────────────────────────┘
                            │ Rede interna Docker (`cloudbridge-net`)
                            │ HTTP/JSON + Basic Auth (sem porta no host!)
                            ▼
  ┌──────────────────────────────────────────────────────────┐
  │  Container `rclone` (`rclone rcd --rc-serve`)            │
  │  • API RC (operations/*, sync/*, config/*, job/*, core/*)│
  │  • Volumes: /config/rclone (rclone.conf) e /cache        │
  └──────────────────────────────────────────────────────────┘
```

- **Por que Node.js (TypeScript) + Fastify no backend?** Excelente desempenho para streaming de uploads/downloads/previews direto para o `rclone rcd` sem carregar arquivos em memória, SSE nativo leve, SQLite integrado do Node 22 (`node:sqlite` sem compilação C++) e tipagem unificada com o frontend em TypeScript.
- **Segurança do `rclone`:** o serviço `rclone` **não publica nenhuma porta no host** e exige autenticação interna (`--rc-user` / `--rc-pass`), acessível exclusivamente pelo backend na rede privada do Docker.

---

## Pré-requisitos

- **Docker Engine** 24+ e **Docker Compose** v2 (`docker compose version`)
- Não é necessário fazer build local: a imagem multi-arquitetura (`linux/amd64` e `linux/arm64`) é publicada automaticamente no GitHub Container Registry em `ghcr.io/uptightglitter/cloudbridge:latest`.
- Opcional (somente na sua máquina local, se quiser gerar tokens OAuth via CLI): [rclone](https://rclone.org/downloads/)

---

## Como Subir em 1 Comando (Sem Build)

1. Baixe apenas o `docker-compose.yml` e o `.env.example` (ou clone o repositório):

   ```bash
   git clone https://github.com/UptightGlitter/cloudbridge.git
   cd cloudbridge
   ```

2. *(Recomendado em produção)* Crie seu arquivo `.env` a partir do exemplo e altere as senhas:

   ```bash
   cp .env.example .env
   ```

   Edite `.env` ajustando principalmente `ADMIN_PASSWORD` e `RCLONE_RC_PASS`.

3. Suba toda a stack baixando a imagem pronta com um único comando:

   ```bash
   docker compose up -d
   ```

4. Para atualizar futuramente para a versão mais recente:

   ```bash
   docker compose pull && docker compose up -d
   ```

5. Acompanhe o status até ambos os containers aparecerem como `healthy`:

   ```bash
   docker compose ps
   ```

---

## Como Acessar

1. Abra o navegador em: **http://localhost:8080** (ou na porta definida em `APP_PORT`).
2. Faça login com o usuário e senha definidos no `.env` (padrão inicial caso não tenha criado `.env`: usuário **`admin`**, senha **`admin123`**).
3. Se estiver usando a senha padrão, acesse **Configurações → Segurança da conta** e altere-a imediatamente.

---

## Como Adicionar a Primeira Nuvem

1. No menu lateral, clique em **Minhas Nuvens** → **Adicionar Nuvem**.
2. Escolha o provedor desejado (ex.: **Drime**, Google Drive, OneDrive, Dropbox, S3, Backblaze B2, Cloudflare R2, SFTP, WebDAV ou Local).
3. Preencha o nome da nuvem e as credenciais:

### Conectando o Drime Cloud

O CloudBridge possui suporte nativo ao **Drime** (usando o backend oficial `drime` do `rclone` v1.73+, já incluído na imagem `rclone/rclone:latest`):

1. Acesse [drime.cloud](https://drime.cloud) → **Settings → Developer** e crie um novo **API Token**.
2. No CloudBridge, vá em **Minhas Nuvens → Adicionar Nuvem → Drime**.
3. Dê um nome (ex.: `meu-drime`) e cole o **API Access Token** (não precisa de OAuth!).
4. Opcionalmente, configure `Workspace ID`, `ID da Pasta Raiz`, `hard_delete`, `chunk_size` e `upload_concurrency`.
5. **Observações do Drime no rclone:**
   - Arquivos no **Vault** (cofre criptografado no navegador) não são expostos pela API do Drime nem pelo rclone.
   - O Drime não suporta data de modificação nem checksum/hash via rclone — o CloudBridge ajusta automaticamente a simulação **Dry-Run** para comparar arquivos pelo tamanho quando o Drime está envolvido.

### Provedores com OAuth em Docker (Headless)

Como o container roda em servidor sem navegador gráfico, o CloudBridge resolve o OAuth de duas formas simples (disponíveis no próprio assistente):

1. **Via `rclone authorize` (recomendado — funciona para qualquer provedor):**
   - No seu computador pessoal (Windows, macOS ou Linux com navegador), execute o comando exibido pelo assistente (ex.: `rclone authorize "drive"` ou `rclone authorize "onedrive"`).
   - Faça login no navegador que abrirá.
   - Copie o objeto JSON do token exibido no terminal e cole no campo **Token OAuth (JSON)** do assistente.
2. **Via URL OAuth Própria (opcional):**
   - Se você possui seu próprio `Client ID` e `Client Secret` (Google Cloud, Azure AD, Dropbox, Box, pCloud), mude para a aba **URL OAuth Própria**, gere a URL de autorização, autorize no navegador e cole o código retornado; o backend troca o código pelo token JSON automaticamente.

### Importar um `rclone.conf` Existente

- Clique em **Importar rclone.conf** na tela **Minhas Nuvens**, envie o arquivo ou cole seu conteúdo, confira a prévia das nuvens detectadas e clique em **Importar**.

---

## Transferindo Arquivos entre Nuvens (Ex.: Google Drive → OneDrive)

1. No menu lateral, clique em **Transferir**.
2. No painel esquerdo, selecione **Google Drive** e navegue até a pasta desejada.
3. No painel direito, selecione **OneDrive** e abra a pasta de destino.
4. Escolha qualquer uma das formas:
   - **Arrastar e soltar:** arraste arquivos/pastas de um painel diretamente para o outro e escolha **Copiar** ou **Mover**.
   - **Botões rápidos:** marque os itens com checkbox (ou `Shift+clique`) e clique em **Copiar →** ou **Mover →**.
   - **Assistente de Tarefa:** clique em **Assistente de Tarefa** para usar modos **Sincronizar** ou **Espelhar**, filtros, limite de banda, checksum e **Simular (Dry-Run)** antes de executar.

---

## Uso com Proxy Reverso e HTTPS

O CloudBridge já suporta cabeçalhos de proxy reverso (`TRUST_PROXY=true`) e cookies seguros automáticos (`COOKIE_SECURE=auto` ou `true`).

- **Pangolin (padrão no `docker-compose.yml`):** o container `cloudbridge-app` já entra na rede externa `pangolin` (enquanto `cloudbridge-rclone` permanece isolado na rede interna `cloudbridge-net`). No painel do Pangolin, crie um recurso apontando para:
  - **Protocolo:** `http`
  - **Host / IP:** `cloudbridge-app`
  - **Porta:** `8080`
- **Nginx:** [`deploy/nginx.conf.example`](deploy/nginx.conf.example) *(desativa `proxy_buffering` para SSE e permite uploads grandes)*.
- **Caddy (HTTPS automático):** [`deploy/Caddyfile.example`](deploy/Caddyfile.example) *(com `flush_interval -1` para SSE em tempo real)*.
- **Traefik:** [`deploy/docker-compose.traefik.yml`](deploy/docker-compose.traefik.yml):
  ```bash
  docker compose -f docker-compose.yml -f deploy/docker-compose.traefik.yml up -d
  ```

---

## SSO com Pocket ID (OIDC)

O CloudBridge suporta qualquer provedor OpenID Connect (PKCE S256 + validação JWKS), incluindo **Pocket ID**, Authentik, Authelia e Keycloak.

1. No **Pocket ID**, crie um novo **OIDC Client**:
   - **Name:** `CloudBridge`
   - **Callback URL:** `https://seu-dominio/api/auth/oidc/callback`
   - *(Opcional)* Ative **PKCE** (ou **Public Client**, caso não queira usar `OIDC_CLIENT_SECRET`).
2. Copie o **Client ID** (e o **Client Secret**, se aplicável) para o seu `.env`:
   ```env
   OIDC_ISSUER_URL=https://id.seudominio.com
   OIDC_CLIENT_ID=seu_client_id
   OIDC_CLIENT_SECRET=seu_client_secret
   OIDC_PROVIDER_NAME=Pocket ID
   # Opcional: restringir quem pode entrar
   # OIDC_ALLOWED_USERS=voce@email.com
   # OIDC_ALLOWED_GROUPS=admins
   # Opcional: desativar login por usuário e senha (somente Pocket ID)
   OIDC_DISABLE_PASSWORD_LOGIN=false
   ```
3. Suba novamente com `docker compose up -d`.
4. Depois de confirmar que o login via **Pocket ID** está funcionando, você pode desativar o login por usuário e senha de duas formas:
   - Pela interface em **Configurações → Segurança → Desativar login por usuário e senha (somente Pocket ID)**, ou
   - Definindo `OIDC_DISABLE_PASSWORD_LOGIN=true` no `.env` e rodando `docker compose up -d`.

---

## Backup e Restauração do `rclone.conf` e do Banco de Dados

Os dados ficam em volumes nomeados persistentes do Docker:
- `cloudbridge_rclone_config` → `/config/rclone/rclone.conf` (configurações e tokens das nuvens)
- `cloudbridge_app_data` → `/data/cloudbridge.db` (usuários, histórico de transferências, agendamentos e configurações)
- `cloudbridge_rclone_cache` → `/cache` (cache temporário do rclone)

### Fazer backup do `rclone.conf`

```bash
docker run --rm \
  -v cloudbridge_rclone_config:/source:ro \
  -v "$(pwd)":/backup \
  alpine cp /source/rclone.conf /backup/rclone.conf.bak
```

> **Atenção:** o arquivo `rclone.conf` contém tokens e senhas ofuscadas das suas nuvens. Guarde o backup em local seguro e criptografado!

### Restaurar o `rclone.conf`

```bash
docker run --rm \
  -v cloudbridge_rclone_config:/dest \
  -v "$(pwd)":/backup:ro \
  alpine cp /backup/rclone.conf.bak /dest/rclone.conf
docker compose restart rclone
```

### Fazer backup do banco de dados do CloudBridge

```bash
docker run --rm \
  -v cloudbridge_app_data:/source:ro \
  -v "$(pwd)":/backup \
  alpine tar czf /backup/cloudbridge-data-backup.tar.gz -C /source .
```

---

## Solução de Problemas

- **Erro "Serviço rclone indisponível":** verifique os logs com `docker compose logs rclone`. Confirme se `RCLONE_RC_USER` e `RCLONE_RC_PASS` são idênticos para `rclone` e `app` (se alterou no `.env`, execute `docker compose up -d --force-recreate`).
- **Erro de autenticação na nuvem (401 / `invalid_grant`):** tokens OAuth podem expirar ou ser revogados. Edite a nuvem em **Minhas Nuvens**, gere um novo token com `rclone authorize` e salve.
- **Progresso em tempo real não atualiza atrás de proxy reverso:** garanta que o proxy não está fazendo buffer de respostas SSE em `/api/events` (no Nginx use `proxy_buffering off;`; no Caddy use `flush_interval -1`).
- **Login retorna erro "Muitas tentativas de login":** proteção contra força bruta ativada após 5 falhas seguidas. Aguarde 15 minutos ou reinicie o contador no banco SQLite se necessário.
- **Esqueci a senha do administrador:** pare o container, remova o usuário ou redefina a senha, ou inicie com um banco limpo se desejar recriar o usuário padrão a partir de `ADMIN_USER`/`ADMIN_PASSWORD`.
- **Usando nuvem tipo `Local`:** a pasta `./local-storage` do host está montada em `/local-storage` dentro do container `rclone`. No explorador, navegue até `local-storage` para acessar seus arquivos locais.
