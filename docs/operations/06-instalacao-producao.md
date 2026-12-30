# Instalação em produção (Docker)

Alvo: servidor doméstico Debian 13, linux/amd64 (plataforma X99, sem AVX-512), rede local. **Não é preciso Node.js nem pnpm no servidor**: o build corre dentro do Docker.
Ficheiros em [`deploy/`](../../deploy/). O estado verificado de cada parte está no fim.

## Visão geral

```
Browser ──HTTP──> web (nginx, :8080) ──/api──> api (NestJS) ──> postgres
                     rede `frontend`            rede `backend` (interna, sem saída)
                                                 api ──> Internet pela rede `egress`
```

- A base de dados **não** publica nenhuma porta; a API também não (só o nginx, por omissão em `127.0.0.1`).
- Volumes persistentes: `<projeto>-pgdata` (PostgreSQL) e `<projeto>-files` (extratos originais importados). `<projeto>-videos` guarda os vídeos descarregados e **não entra no backup**: podem voltar a ser pedidos.
- A API aplica `prisma migrate deploy` no arranque: só migrations já escritas, nunca reset, nunca apaga dados. Se falhar, não arranca. **Antes disso** confirma que uma instalação que já tinha dados não perdeu a base; se perdeu, não arranca nem cria nenhuma ([Arranque recusado](09-backup-e-restauracao.md#arranque-recusado)).
- Contentor da API: utilizador não-root, sistema de ficheiros só de leitura, sem capacidades Linux, `no-new-privileges`.

## Requisitos

Docker Engine com o plugin Compose v2 (`docker compose version`) e `openssl`. Nada mais.

## 1. Obter o código

```bash
git clone https://github.com/guiazca/home-erp.git home-erp && cd home-erp/deploy
```

(Alternativa sem descarregar imagens: construir as imagens a partir deste código, com `docker compose -f compose.prod.yaml -f compose.build.yaml up -d --build` no passo 3, em vez do comando com `HOME_ERP_VERSION`. Alternativa sem acesso à Internet no servidor: construir noutra máquina, `docker save guiazca/home-erp:api-<versão> guiazca/home-erp:web-<versão> guiazca/home-erp:backup-agent-<versão> | gzip > home-erp-images.tgz`, copiar, `docker load` e usar o mesmo comando do passo 3.)

## 2. Segredos

**Sem Infisical** (arranque simples e recuperação):

```bash
./scripts/gen-secrets.sh          # cria deploy/.env (0600) com segredos aleatórios; recusa sobrescrever
```

Guarde uma cópia desse ficheiro fora do servidor (gestor de palavras-passe). **Sem estes segredos não há acesso à base de dados.**

**Com Infisical** (padrão do OnPromise): ver [`deploy/infisical/README.md`](../../deploy/infisical/README.md). O Agent escreve `/srv/homelab/secrets/home-erp/.env` e (serviço de backup, menor privilégio) `backup-agent.env`; arranca-se com `ENV_FILE=…/.env BACKUP_AGENT_ENV_FILE=…/backup-agent.env`.

Definições relevantes (em `deploy/.env.example`):

| Variável                 | Notas                                                                                                                                                |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `COOKIE_SECURE`          | `false` enquanto o acesso for por HTTP na LAN (um cookie seguro não é enviado por HTTP e o login falharia). `true` atrás de HTTPS.                   |
| `WEB_BIND`               | IP em que o nginx escuta. Omissão `127.0.0.1`. Para a LAN, o IP do servidor, não `0.0.0.0` se houver interface pública.                              |
| `WEB_PORT`               | Omissão `8080`.                                                                                                                                      |
| `HOME_ERP_API_OFFLINE`   | `true` corta a saída da API para a Internet. Omissão: com saída. Ver [Saída para a Internet](#saída-para-a-internet).                                |
| `HOME_ERP_EGRESS_BRIDGE` | Nome da interface de saída no anfitrião (até 15 caracteres). Omissão `herp-egress`. Duas instalações no mesmo servidor precisam de nomes diferentes. |

## 3. Arrancar

```bash
docker login                                         # só se o repositório guiazca/home-erp no Docker Hub for privado (pull anónimo negado)
export HOME_ERP_VERSION=<versão a instalar, por exemplo 1.0.0>   # obrigatória em TODOS os comandos compose deste guia
docker compose -f compose.prod.yaml up -d
docker compose -f compose.prod.yaml ps               # api, postgres, web e backup-agent em "healthy"
```

As imagens (`guiazca/home-erp:api-<versão>` e `web-<versão>`, linux/amd64) são publicadas pelo workflow **Release** (`.github/workflows/release.yml`). Corre quando o proprietário empurra uma tag `vX.Y.Z` (estável) ou `vX.Y.Z-beta.N` (beta), ou manualmente para o canal Development a partir da `main`. Antes de publicar, corre o secret-scan, o lint, o typecheck e os testes unitários e de integração, com migrations e _drift_, e **recusa sobrescrever uma versão existente**. As imagens `backup-agent-<versão>` saem no mesmo ciclo. Cada publicação cria também tags imutáveis `api-<sha completo>` e `web-<sha completo>`. Para construir no servidor em vez de descarregar: `docker compose -f compose.prod.yaml -f compose.build.yaml up -d --build`. Defina `HOME_ERP_VERSION` no `.env` para não o repetir.

Abrir `http://<WEB_BIND>:<WEB_PORT>` e criar a conta do agregado.

**Depois de criar a conta, feche o registo**: em Configurações → Utilizadores, com a sessão do administrador da instância, passe o registo de «Aberto» a «Fechado» (ver [documento 10](10-registo-de-utilizadores.md)). O registo fica **aberto por omissão**; sem este passo, qualquer pessoa com acesso à porta pode criar uma conta na instalação. HTTPS por proxy reverso (Traefik do OnPromise) é uma decisão futura; quando existir, ligar o serviço `web` à rede `proxy` num ficheiro de override e pôr `COOKIE_SECURE=true`.

### Instalar no telemóvel

O Home ERP pode ser instalado a partir do browser, sem loja de aplicações: em **O meu perfil → Instalar no telemóvel** estão o botão, quando o browser o oferece, e os passos para iPhone e Android. Instala-se em cada telemóvel e atualiza-se com o servidor.

- **HTTPS:** o Chrome no Android só instala a aplicação [a partir de um endereço HTTPS](https://web.dev/articles/install-criteria). Por HTTP, na rede local, pode ficar só um atalho que abre no browser; o ecrã avisa.
- **Fora de casa:** instalar não muda quem chega ao servidor. Sem ligação a ele, a aplicação não abre.
- **Sem modo offline, de propósito:** não há _service worker_, por isso nenhum dado da casa fica guardado no telemóvel por causa da instalação e nunca se vê uma versão antiga.
- **Por verificar:** ainda não foi instalada num iPhone nem num Android reais.

### Saída para a Internet

A API sai para a Internet pela rede `egress`, em que só ela está. Os módulos que leem serviços externos (preços, e-mail, vídeos, jogos) dependem disso. A base de dados e o serviço de backup continuam sem saída, e a API continua sem portas publicadas.

- **Cortar a saída:** `HOME_ERP_API_OFFLINE=true` no `.env` e `docker compose -f compose.prod.yaml down && docker compose -f compose.prod.yaml up -d`. Nunca juntar `-v` ao `down`: apagaria os dados.
- **O que a rede não limita:** o Docker não restringe destinos, por isso a API também alcança a rede local do servidor. O seguidor de preços recusa endereços privados no código. Para o impor a toda a API, acrescentar no anfitrião uma regra na cadeia `DOCKER-USER` para a interface `herp-egress`, como `iptables -I DOCKER-USER -i herp-egress -d 192.168.0.0/16 -j DROP` (repetir para `10.0.0.0/8` e `172.16.0.0/12`, se a rede local os usar). Este exemplo não foi ensaiado no servidor real.

### Descarregador de vídeos

Vem ligado, por decisão do proprietário (29/12/2026). O yt-dlp e o ffmpeg já estão na imagem da API; para desligar, `VIDEO_DOWNLOADS_WORKER=off` no `.env` e `docker compose -f compose.prod.yaml up -d`. Precisa da saída para a Internet.

- **Antes de usar:** confirmar que tem direito a descarregar o conteúdo. Os termos do YouTube e do Instagram podem proibi-lo, e essa validação não está feita. O módulo não usa contas nem contorna DRM ou controlos de acesso; o Instagram recusa muitas vezes sem sessão iniciada.
- **Espaço:** até 2 GiB por vídeo e 20 GiB por família (`VIDEO_DOWNLOADS_STORAGE_BUDGET_BYTES`). Os ficheiros só saem quando alguém os remove no ecrã.
- **Depois de um restauro**, um vídeo descarregado depois do backup fica no volume sem pedido associado, e um pedido cujo ficheiro já não exista aparece como tal no ecrã.
- **Se a fonte deixar de funcionar**, a causa habitual é a versão do yt-dlp, fixa em `deploy/Dockerfile.api` (`YT_DLP_VERSION`). Atualiza-se com uma nova imagem.

### Ligar o Gmail

A Central de e-mails só lê uma caixa depois de a instalação ter um cliente OAuth próprio e de o dono da conta a autorizar na Google. Só o proprietário cria este cliente; ninguém precisa de dar palavras-passe ao Home ERP.

1. Em [console.cloud.google.com](https://console.cloud.google.com), criar um projeto e ativar a **Gmail API**.
2. Em **Google Auth Platform**, preencher a marca (_Branding_), escolher o público **Externo** e acrescentar o âmbito `https://www.googleapis.com/auth/gmail.modify`. Este âmbito lê, move para o lixo e envia; a aplicação só envia pedidos de cancelamento de subscrições confirmados no ecrã, e nunca apaga para sempre.
3. Criar um cliente do tipo **Aplicação Web** com o URI de redirecionamento `https://<endereço do Home ERP>/api/v1/mail/gmail/callback`. A Google só aceita HTTPS com um domínio, ou `http://localhost`.
4. No `.env`, preencher `GMAIL_OAUTH_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_SECRET` e `GMAIL_OAUTH_REDIRECT_URI` (igual ao do passo 3). Uma instalação anterior precisa também de `MAIL_TOKEN_KEY`, com o resultado de `openssl rand -base64 32`. Com os três primeiros incompletos, ou sem a chave, a API não arranca e diz que variável falta.
5. `docker compose -f compose.prod.yaml up -d`, abrir **Central de e-mails**, adicionar a conta e ligar.

- **Instalação só na rede local, sem HTTPS:** usar `http://localhost:8080/api/v1/mail/gmail/callback` e fazer a ligação por um túnel, `ssh -L 8080:<WEB_BIND>:8080 <servidor>`, com o Home ERP aberto em `http://localhost:8080`. Só é preciso ao ligar cada conta; depois usa-se o endereço habitual.
- **Modo de teste da Google:** enquanto o cliente estiver em _Testing_, só entram as pessoas da lista de teste e a autorização [acaba ao fim de sete dias](https://support.google.com/cloud/answer/15549945). O ecrã pede então para ligar de novo. Para durar, publicar a aplicação (_Publish app_); sem verificação, a Google mostra um aviso e aceita até 100 pessoas. A Google pode exigir mais dados da marca para o permitir.
- **Primeira leitura:** a API lê cerca de 100 mensagens por minuto, pelo limite da Google, e guarda as 10 000 mais recentes. Uma caixa cheia demora mais de uma hora e meia; depois só lê o que é novo, de seis em seis horas ou com «Ler agora».
- **Cancelar subscrições:** os pedidos, num clique ou por e-mail, só saem com `MAIL_UNSUBSCRIBE_ENABLED=true` no `.env`. Bloquear um remetente não precisa desta variável; uma conta com bloqueios é lida de 15 em 15 minutos.
- **Cópia da `MAIL_TOKEN_KEY`:** não vai no backup. O cofre de credenciais usa a mesma chave. Sem ela, um restauro mantém as contas, mas cada uma tem de ser ligada de novo.
- **Por verificar:** estes passos ainda não foram feitos com uma conta Google real.

**Uma só instância da API.** Não correr duas sobre a mesma base: os trabalhos em
segundo plano contam com um único processo. No arranque, a API dá por
interrompidas todas as confirmações de importação em curso, incluindo as de outra
instância.

## 4. Atualizar

```bash
./scripts/backup.sh                      # SEMPRE antes de atualizar
git pull
# defina HOME_ERP_VERSION para a nova versão publicada
docker compose -f compose.prod.yaml pull && docker compose -f compose.prod.yaml up -d
docker compose -f compose.prod.yaml logs api | grep -i -E "migrat|error"
```

### Da 1.3 para a 2.0

Fazer isto depois do backup e antes do `up -d`. O rollback é restaurar o backup com as imagens da 1.3.0.

> Ensaiado a 30/12/2026 com os dados de demonstração da 1.3.0, em PostgreSQL 16 e sem Docker: as migrações aplicam-se, a API arranca, a entrada funciona, e as contas, os cartões e os saldos ficam iguais. Uma categoria principal repetida pára a atualização com a mensagem certa. **Por ensaiar:** as imagens publicadas, o `.env.postgres` no Compose, o rollback e dados reais.

1. **Criar `.env.postgres`** ao lado do `.env`, com os valores que a instalação já usa. A palavra-passe não pode mudar: a base já existe com ela.

   ```bash
   (umask 077; grep -E '^POSTGRES_(USER|DB|PASSWORD)=' .env > .env.postgres)
   grep -c = .env.postgres      # tem de dar 3
   ```

   Com o Infisical, criar um ficheiro só com estas três variáveis e indicá-lo em `POSTGRES_ENV_FILE`. Sem o ficheiro, o Compose recusa arrancar.
2. **Categorias principais repetidas:** se existirem, a API não arranca e o registo diz quais são. Para ver antes:

   ```bash
   docker compose -f compose.prod.yaml exec postgres sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB" -c "SELECT \"householdId\", name, count(*) FROM categories WHERE \"parentId\" IS NULL GROUP BY 1, 2 HAVING count(*) > 1"'
   ```

3. **Ligar o Gmail** exige `MAIL_TOKEN_KEY` no `.env` ([como ligar](#ligar-o-gmail)). O resto funciona sem ela.

**Rollback:** voltar a `HOME_ERP_VERSION` anterior (ou a uma tag `api-<sha>`/`web-<sha>`) e `up -d`. Migrations já aplicadas **não** são revertidas automaticamente: se uma migration nova alterou dados ou o esquema de forma incompatível, o caminho seguro é restaurar o backup feito antes da atualização (secção Restauro). A partir da 0.3.0, seguir o procedimento ensaiado em [18](18-atualizacao-e-rollback.md).

## 5. Backup

```bash
BACKUP_DIR=/srv/backups/home-erp ./scripts/backup.sh            # cria home-erp-<data>/ e verifica-o
# Os scripts usam o projeto Compose `home-erp` (definido em compose.prod.yaml). Se o alterar, defina COMPOSE_PROJECT_NAME com o mesmo nome.
BACKUP_DIR=/srv/backups/home-erp ./scripts/backup.sh --prune    # idem + mantém só os 14 mais recentes
```

Cada conjunto tem `db.dump` (pg_dump formato custom), `files.tar.gz`, `counts.txt` (contagens de referência) e `SHA256SUMS`.

Periodicidade recomendada: **diária** (um `cron` do proprietário; o projeto não agenda nada) e sempre antes de atualizar. Retenção: 14 conjuntos diários, mais um conjunto mensal guardado à parte. **Copie os backups para outro disco ou máquina**; um backup no mesmo disco não protege contra a falha do disco. Os backups contêm dados financeiros reais: permissões `0700`, nunca no Git.

Verificar a integridade a qualquer momento: `./scripts/verify-backup.sh <conjunto>`.

## 6. Restauro

**Ensaio isolado (recomendado, periodicamente):** restaura tudo num PostgreSQL temporário sem rede e num volume temporário, sem tocar na produção:

```bash
./scripts/restore-isolated.sh /srv/backups/home-erp/home-erp-<data>
```

Confirma que o dump restaura sem erros, que as contagens batem com as do backup e que cada ficheiro restaurado tem o SHA-256 guardado na base. Corrido assim, no anfitrião, **não** confirma a compatibilidade do esquema com a versão instalada, e o resultado di-lo; essa verificação é feita pelo serviço de backup, no ensaio pedido na aplicação e sempre antes de um restauro real.

**Restauro real** (perda da base ou do servidor; manual e deliberado, nunca automático): siga o procedimento do [documento 09, «Recuperação sem a API»](09-backup-e-restauracao.md#recuperação-sem-a-api-nem-o-serviço), com `recover.sh`, e tenha em conta a nota «Por confirmar» desse documento sobre bases perdidas. **Não use o `pg_restore` manual que este guia descrevia:** a API passou a recusar arrancar sobre uma base perdida (BKP-010), e o restauro manual não reconcilia os acessos nem respeita o bloqueio de escritas (D12, BKP-008).

## 7. Recuperar sem o Infisical

O ficheiro `.env` já renderizado continua válido enquanto existir em disco; a aplicação não consulta o Infisical em tempo de execução. Se o Agent ou o Infisical estiverem em baixo, arrancar normalmente com `ENV_FILE`. Se o `.env` se perdeu, repor a partir da cópia dos segredos. Gerar segredos novos (`gen-secrets.sh`) só serve numa instalação nova: a palavra-passe do PostgreSQL só é aplicada na criação do volume. Trocar `SESSION_SECRET` apenas termina as sessões abertas.

## Estado verificado em 20/11/2026 (stack 0.2.0)

Tabela **histórica**: regista o que foi verificado a 20/11/2026, na stack 0.2.0. Desde então entraram alterações ao backup, ao restauro e ao arranque (0.3.0 e `main`) que **não** foram repetidas nesta stack. Para o estado atual, ver [estado atual](01-current-state.md) e o [documento 09](09-backup-e-restauracao.md).

| Item                                                                                                                             | Estado                                                      |
| -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Build das imagens da API e do web (linux/arm64, nesta máquina)                                                                   | verificado                                                  |
| Stack completa (postgres + api + web), healthchecks, migrations no arranque                                                      | verificado                                                  |
| Smoke tests (29 + 21 + 14 + 43 verificações) através do nginx contra a stack Docker                                              | verificado                                                  |
| Persistência de base e de ficheiros após `down`/`up`                                                                             | verificado                                                  |
| PostgreSQL sem portas publicadas                                                                                                 | verificado (`docker port`)                                  |
| Backup, verificação e deteção de backup corrompido                                                                               | verificado                                                  |
| Restauro isolado completo (contagens + SHA-256 de 15 ficheiros)                                                                  | verificado                                                  |
| Build linux/amd64 (imagens construídas sob emulação; motor Prisma `debian-openssl-3.0.x`, `argon2` carrega, `uname -m` = x86_64) | verificado. A stack completa **não** foi executada em amd64 |
| Instalação num Debian 13 real, Infisical Agent real, HTTPS                                                                       | **não verificado** (sem acesso ao servidor)                 |
