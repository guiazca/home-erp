# P0 — Contenção da SEC-001 em produção (0.3.0)

**Estado: P0 ABERTO.** Nada foi executado em produção: não houve acesso,
deployment nem release. Aplicar é uma decisão e uma ação do proprietário. Só
fecha com a contenção ou a correção instalada **e verificada** na instalação.

## O problema

Um único pedido **sem autenticação**, com o corpo comprimido seguido de bytes a
mais, termina o processo da API
([GHSA-27r3-jxmh-p828](https://github.com/advisories/GHSA-27r3-jxmh-p828),
CVE-2026-111181; `body-parser` `>= 2.0.0, < 2.4.0`). O contentor volta a
arrancar, e **os contadores do limite de login, que vivem em memória, voltam a
zero**. Quem alcance o ERP pode assim tentar palavras-passe muito acima do
limite. O efeito sobre o limite é próprio do Home ERP; o advisory só fala de
indisponibilidade.

Afetada: a 0.3.0 (reproduzido em imagens construídas da tag). A 0.2.0 usa a
mesma versão da dependência: **presume-se afetada, não foi testada**.

## ⚠️ Limite de login: voltar a aplicar se foi aplicado antes de 28/11/2026

Os ficheiros desta contenção incluem a
[mitigação do limite de login](20-mitigacao-login-0.3.0.md). A versão anterior
**contornava-se** (BKP-005), com o `verify.sh` dela a responder `PROTEGIDO`. A
atual não escolhe o que limitar pelo caminho. **Quem já tinha a contenção
aplicada** tem de copiar de novo o `nginx.conf` e repetir o comando de
[«Aplicar»](#aplicar), com `--force-recreate`, e verificar com o
`mitigations/xff-0.3.0/verify.sh` (copiar também a pasta `xff-0.3.0`), além do
`verify.sh` desta pasta, que só mede a SEC-001. Ler no documento 20 **o que a
regra custa** ([O que a mitigação faz](20-mitigacao-login-0.3.0.md#o-que-a-mitigação-faz)).

Continua a ser prudente **não expor o ERP a redes que não sejam de confiança** e
usar palavras-passe longas e únicas.

## O que muda

A mesma imagem 0.3.0, sem release nem migrations. O contentor `web` passa a usar
um `nginx.conf` que é o da mitigação do login **mais uma regra**: recusa, com
415, qualquer pedido cujo cabeçalho `Content-Encoding` **tenha um valor**, seja
ele qual for (incluindo `identity` e `0`). A aplicação web nunca comprime o que
envia. Um cabeçalho **vazio** passa: o nginx não o distingue da sua ausência, e
a API trata-o como «sem compressão».

> **Se já copiaste uma versão anterior destes ficheiros:** a primeira versão da
> regra deixava passar `Content-Encoding: 0` (XSEC-007). Não se encontrou forma
> de explorar isso (a API recusa esse valor com 415). Volta a copiar o
> `nginx.conf` e repete o comando de [«Aplicar»](#aplicar), **com
> `--force-recreate`**: sem essa opção o Compose não recria o `web` só porque o
> conteúdo do ficheiro mudou, e o nginx continua a correr a regra antiga. Nem o
> `verify.sh` nem a leitura do ficheiro mostram qual das duas regras está ativa:
> usar a prova com `Content-Encoding: 0` da mesma secção.

Ficheiros: [`deploy/mitigations/sec-001-0.3.0/`](../../deploy/mitigations/sec-001-0.3.0/).
**Substitui** o `compose.yaml` da `xff-0.3.0`: usar um ou outro, **nunca os
dois**. Montam o mesmo ficheiro e **ganha o último `-f`**: com a `xff-0.3.0`
depois, o nginx fica sem a regra desta contenção.

**Quem já tiver a `xff-0.3.0` aplicada** tem de **trocar** a referência, e não
acrescentar outra, em todos os sítios onde esteja guardada: `COMPOSE_FILE` (no
ambiente ou no `.env`), Portainer, OnPromise, guiões ou unidades de arranque.

## Antes de aplicar

1. Confirmar a versão **em execução**, nos contentores e não nas variáveis:
   `docker ps --format '{{.Names}}  {{.Image}}'` mostra a etiqueta de cada um.
   Só foi testada com a **0.3.0**. **Se a API não correr a 0.3.0, parar aqui:**
   os comandos abaixo poriam um `web` 0.3.0 à frente de outra versão da API.
   Confirmar também o nome do projeto com `docker compose ls`. Se não for
   `home-erp`, definir `COMPOSE_PROJECT_NAME` com esse nome em todos os comandos.
2. `HOME_ERP_VERSION` tem de estar definida com a versão instalada. Sem ela, o
   `compose.prod.yaml` assume 0.2.0 e um `up` faz **regredir** a aplicação.
3. Medir o estado atual, de outro dispositivo da rede:
   `./mitigations/sec-001-0.3.0/verify.sh http://<endereço do ERP>`
   (resultado esperado antes: `EXPOSTO`). **Este script não envia o ataque**:
   usa um corpo comprimido válido, que não derruba nenhuma versão, não cria
   dados e não toca em contas.
4. Ver se há sinais de ocorrências passadas (a ausência não prova nada: os
   registos podem ter rodado):
   `docker compose -f compose.prod.yaml logs api | grep -c Z_DATA_ERROR` e
   `docker inspect -f '{{.RestartCount}}' <contentor da api>`.

**Não correr as reproduções da auditoria contra a produção:** derrubam a API.

## Aplicar

Copiar as pastas `sec-001-0.3.0` e `xff-0.3.0` para `deploy/mitigations/` da
instalação (a segunda pelo `verify.sh` do limite de login; o *override* a usar é
só o da primeira). O `nginx.conf` tem de ser legível por todos (`chmod 644`). Com as
mesmas variáveis de sempre (`ENV_FILE`, `BACKUP_AGENT_ENV_FILE`,
`BACKUP_HOST_DIR`, `WEB_BIND`, `WEB_PORT` e, se a instalação as usar,
`HOME_ERP_IMAGE` e `COMPOSE_PROJECT_NAME`). Os comandos assumem que a
verificação anterior confirmou a **0.3.0**:

```bash
cd <instalação>/deploy
export HOME_ERP_VERSION=0.3.0
docker compose -f compose.prod.yaml -f mitigations/sec-001-0.3.0/compose.yaml config --images   # tem de mostrar 0.3.0
docker compose -f compose.prod.yaml -f mitigations/sec-001-0.3.0/compose.yaml up -d --force-recreate --no-deps web
./mitigations/sec-001-0.3.0/verify.sh http://<endereço do ERP>    # esperado: CONTIDO
./mitigations/xff-0.3.0/verify.sh http://<endereço do ERP>        # esperado: PROTEGIDO (limite de login)
curl -s -o /dev/null -w '%{http_code}\n' -H 'Content-Encoding: 0' http://<endereço do ERP>/healthz    # esperado: 415
```

O último comando prova que o nginx **em execução** tem a regra atual: 415. Um
200 significa que corre a regra antiga ou nenhuma. É um pedido vazio de
verificação de estado, sem corpo comprimido.

Depois, abrir o ERP no browser, entrar e navegar.

`--no-deps web` limita a ação ao `web`: base de dados, API e backups não são
tocados. `--force-recreate` obriga a recriá-lo mesmo quando só mudou o conteúdo
do `nginx.conf`. Há uma interrupção curta da interface.

> ⚠️ **Qualquer `up` posterior sem o segundo `-f` desfaz a contenção.** Isto
> inclui o Portainer, o OnPromise ou outro automatismo que recrie a stack. Usar
> sempre os dois ficheiros, ou definir
> `COMPOSE_FILE=compose.prod.yaml:mitigations/sec-001-0.3.0/compose.yaml`.

## Reverter

Antes de qualquer um destes comandos, definir **as mesmas variáveis** de
[«Aplicar»](#aplicar). Sem `WEB_BIND` e `WEB_PORT`, o `web` é recriado em
`127.0.0.1:8080` e o ERP **deixa de ser acessível pela rede**. Voltar à
`xff-0.3.0` exige a pasta dela em `deploy/mitigations/`: quem nunca a instalou
tem de a copiar primeiro.

**Se tinhas a `xff-0.3.0` aplicada antes, ou queres manter a correção do
`X-Forwarded-For`,** volta a ela, e não ao Compose simples:

```bash
HOME_ERP_VERSION=0.3.0 docker compose -f compose.prod.yaml -f mitigations/xff-0.3.0/compose.yaml up -d --force-recreate --no-deps web
```

Repõe **só** a SEC-001; mantém a mitigação do login (a versão que estiver nesses ficheiros: confirmar que é a atual, com o `verify.sh` dela).

Para retirar **as duas** proteções:

```bash
HOME_ERP_VERSION=0.3.0 docker compose -f compose.prod.yaml up -d --force-recreate --no-deps web
```

Repõe os dois defeitos (SEC-001 e o contorno original do limite de login).

Em qualquer dos casos, atualizar também a referência guardada (`COMPOSE_FILE`,
Portainer, OnPromise ou outro automatismo).

## Antes de atualizar a aplicação

Retirar este override: tal como o da `xff-0.3.0`, não passa a porta no `Host`, e
uma versão com a verificação CSRF recusaria todas as alterações. O
[`nginx.conf`](../../deploy/nginx.conf) da versão seguinte já tem a regra, e a
correção na dependência vai no código. **Enquanto não houver uma release com a
correção, retirar o override e atualizar para uma versão sem ela volta a
expor.** Não há release autorizada.

## Limitações

- **Não é a correção.** A API 0.3.0 continua vulnerável. Só fica protegido o
  tráfego que passa **por este nginx**: se a porta da API for alcançável de
  outra forma (outro proxy a apontar para o contentor `api`, porta publicada,
  outro contentor na mesma rede), não há proteção.
- Do limite de login só trata o que o [documento 20](20-mitigacao-login-0.3.0.md) descreve.
- Outras causas de reinício da API continuam a limpar os contadores.
- Um cliente que envie corpos comprimidos passa a receber 415. Não se conhece
  nenhum no Home ERP; um proxy à frente que comprima pedidos deixaria de
  funcionar.
- Com outro proxy à frente, aplica-se o aviso do
  [documento 20](20-mitigacao-login-0.3.0.md#se-houver-outro-proxy-à-frente). A
  topologia de produção não é conhecida.
- **Testado só** no Mac (arm64), com imagens **construídas localmente** da tag
  `v0.3.0`, não com as publicadas. **Não testado:** `linux/amd64` em hardware
  real, Debian 13, o Docker do servidor, a 0.2.0.

## Correção no código (em desenvolvimento)

`body-parser` 2.4.0 (a versão corrigida da linha 2.x), com teste de regressão, e
a mesma regra no `nginx.conf` do produto. **Integrar no código não protege
nenhuma instalação:** até haver uma release com a correção, instalada e
verificada, a produção continua como estava. A 2.4.0 passa a aceitar também
`zstd`; essa via está coberta pelo teste e é recusada pela regra
do nginx.
