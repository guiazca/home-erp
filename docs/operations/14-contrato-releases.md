# Contrato de releases e versão instalada

**Versão do contrato:** `schemaVersion: 1` · **Data:** 24 de novembro de 2026
**Decisão:** [ADR-0016](../decisions/ADR-0016-release-management.md)
**Consumidor previsto:** Dashboard do OnPromise (comparar versão instalada × última publicada).

> Descreve o que está implementado e foi exercitado no GitHub/Docker Hub. O que **não foi verificado**
> está na secção [Verificação e limites](#verificação-e-limites) — lê-la antes de integrar.

---

## 1. Versionamento e canais

Semantic Versioning 2.0.0. O canal deduz-se **só** da versão:

| Versão          | Canal         | Exemplo          | Tag Git         | Release no GitHub                                         |
| --------------- | ------------- | ---------------- | --------------- | --------------------------------------------------------- |
| `X.Y.Z`         | `stable`      | `0.3.0`          | `v0.3.0`        | `v0.3.0` (marcada «Latest»)                               |
| `X.Y.Z-beta.N`  | `beta`        | `0.3.0-beta.2`   | `v0.3.0-beta.2` | `v0.3.0-beta.2` (pré-lançamento) + rolante `channel-beta` |
| `X.Y.Z-alpha.N` | `development` | `0.3.0-alpha.57` | — (sem tag)     | só a rolante `channel-development` (pré-lançamento)       |

Nenhuma outra forma é válida (`rc`, `dev`, `+build`…). Na `development`, `N` é o
número da execução do workflow, por isso cresce sempre.

Ordem de precedência (semver §11): `0.3.0-alpha.9 < 0.3.0-alpha.10 < 0.3.0-beta.1 < 0.3.0 < 0.3.1`.

## 2. Versão instalada — `GET /api/v1/system/version`

|                                         |                                                                                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **URL (produção)**                      | `http://<anfitrião>:8080/api/v1/system/version` (o nginx do pacote `deploy/` faz proxy de `/api/`). A API não publica porta própria. |
| **Autenticação**                        | `Authorization: Bearer <SYSTEM_INFO_TOKEN>`                                                                                          |
| **Sem token configurado na instalação** | `404` (o endpoint não existe)                                                                                                        |
| **Token em falta ou errado**            | `401` (`application/problem+json`)                                                                                                   |
| **Cache**                               | `Cache-Control: no-store`                                                                                                            |
| **Durante um restauro de backup**       | `503` (manutenção; tentar mais tarde)                                                                                                |

O token é gerado por `deploy/scripts/gen-secrets.sh` (variável `SYSTEM_INFO_TOKEN`
no `.env` da API, ≥ 32 caracteres; a API recusa arrancar com um token mais curto).
Em instalações já existentes, acrescentar a variável ao `.env` e reiniciar a API.

### Resposta `200` — instalação estável

```json
{
  "schemaVersion": 1,
  "product": "home-erp",
  "version": "0.3.0",
  "channel": "stable",
  "commit": "5a3ec7a1fdf04e9393ae2913b80fb8eabe318d8e",
  "build": { "number": 12, "date": "2026-12-01T10:00:00.000Z" },
  "image": { "digest": "sha256:9f2c…(64 hex)" }
}
```

### Resposta `200` — build local, fora de uma imagem de release

```json
{
  "schemaVersion": 1,
  "product": "home-erp",
  "version": "0.3.0-alpha.0",
  "channel": "development",
  "commit": null,
  "build": { "number": null, "date": null },
  "image": { "digest": null }
}
```

Regras dos campos:

- `version`, `channel`: sempre presentes e coerentes entre si.
- `commit`, `build.*`: gravados na imagem pelo pipeline; `null` se ausentes. Nunca inventados.
- `image.digest`: **não pode estar dentro da própria imagem**. É o digest da imagem da
  API que quem instalou fornece em `HOME_ERP_IMAGE_DIGEST` (no `compose.prod.yaml`:
  variável `HOME_ERP_API_IMAGE_DIGEST`, copiada do manifesto). `null` se não foi fornecido.

Erros:

```json
{
  "type": "https://home-erp.local/problems/unauthorized",
  "title": "Não autenticado",
  "status": 401,
  "detail": "Token inválido.",
  "correlationId": "…"
}
```

## 3. Última versão publicada — manifesto

Cada release publica `manifest.json` (e `manifest.json.sha256`) como asset.

```json
{
  "schemaVersion": 1,
  "product": "home-erp",
  "channel": "stable",
  "version": "0.3.0",
  "tag": "v0.3.0",
  "prerelease": false,
  "releasedAt": "2026-12-01T10:00:00.000Z",
  "commit": "5a3ec7a1fdf04e9393ae2913b80fb8eabe318d8e",
  "build": {
    "number": 12,
    "date": "2026-12-01T10:00:00.000Z",
    "runUrl": "https://github.com/guiazca/home-erp/actions/runs/123456789"
  },
  "releaseUrl": "https://github.com/guiazca/home-erp/releases/tag/v0.3.0",
  "changelogUrl": "https://github.com/guiazca/home-erp/blob/v0.3.0/CHANGELOG.md",
  "images": {
    "api": {
      "repository": "guiazca/home-erp",
      "tag": "api-0.3.0",
      "reference": "guiazca/home-erp:api-0.3.0",
      "digest": "sha256:<64 hex>",
      "pinnedReference": "guiazca/home-erp@sha256:<64 hex>",
      "platforms": ["linux/amd64"]
    },
    "web": { "…": "mesma forma, tag web-0.3.0" },
    "backupAgent": { "…": "mesma forma, tag backup-agent-0.3.0" }
  }
}
```

`tag` é `null` no canal `development`. `pinnedReference` é a referência a usar para
instalar: imutável e verificável contra o digest.

### Onde obter o manifesto de cada canal

O repositório `guiazca/home-erp` é **privado**: não há URL anónima. Usar a API REST do
GitHub com um token **só de leitura** (ver §6):

| Canal         | Release a consultar                                                                   |
| ------------- | ------------------------------------------------------------------------------------- |
| `stable`      | `GET https://api.github.com/repos/guiazca/home-erp/releases/latest`                   |
| `beta`        | `GET https://api.github.com/repos/guiazca/home-erp/releases/tags/channel-beta`        |
| `development` | `GET https://api.github.com/repos/guiazca/home-erp/releases/tags/channel-development` |

Em cada resposta, escolher o asset com `name == "manifest.json"` e descarregá-lo:

```bash
TOKEN=…   # token GitHub só de leitura (nunca em logs)
H=(-H "Authorization: Bearer $TOKEN" -H "X-GitHub-Api-Version: 2022-11-28")

ASSET_URL=$(curl -fsS "${H[@]}" https://api.github.com/repos/guiazca/home-erp/releases/latest \
  | jq -r '.assets[] | select(.name=="manifest.json") | .url')
curl -fsSL "${H[@]}" -H "Accept: application/octet-stream" "$ASSET_URL" -o manifest.json
```

`/releases/latest` nunca devolve pré-lançamentos: por construção, `stable` é a última
release não-pré-lançamento. As releases rolantes `channel-*` são sempre pré-lançamento.

## 4. Como o Dashboard compara

1. Ler `installed` (§2) e escolher o canal a seguir. **Por omissão, o canal da própria
   instalação** (`installed.channel`); mudar de canal é uma decisão do utilizador.
2. Obter o manifesto desse canal (§3) e validar `schemaVersion == 1` e `product == "home-erp"`.
   Se `schemaVersion` for maior que o conhecido, tratar como «formato desconhecido», não como erro de versão.
3. Comparar `installed.version` com `manifest.version` por **precedência semver 2.0.0**
   (não por texto): `manifest > installed` → atualização disponível; igual → atualizado;
   `manifest < installed` → instalação mais nova que o canal (ex.: beta instalada, canal stable).
4. Verificações de coerência quando as versões são iguais (apresentar como aviso):
   `installed.commit` ≠ `manifest.commit`, ou `installed.image.digest` ≠ `manifest.images.api.digest`.
   Se `installed.image.digest` for `null`, o digest simplesmente não foi fornecido — não é erro.
5. Para mostrar o que mudou: `manifest.changelogUrl` / `manifest.releaseUrl`.

Implementação de referência da comparação: `compareSemver` em
[`scripts/release/lib.mjs`](../../scripts/release/lib.mjs) (testada).

Esta fase **só consulta**. Aplicar a atualização (puxar `pinnedReference`, migrar,
reiniciar) é um passo futuro e **não existe**: as migrations correm no arranque da API
e o rollback exige backup prévio — ver [06](06-instalacao-producao.md) e [09](09-backup-e-restauracao.md).

## 5. Imagens Docker

Repositório `guiazca/home-erp` no Docker Hub, `linux/amd64`:

| Tag                                | Mutável?                                 | Uso                                             |
| ---------------------------------- | ---------------------------------------- | ----------------------------------------------- |
| `<serviço>-<versão>` (`api-0.3.0`) | **Não** — o workflow recusa sobrescrever | instalar                                        |
| `<serviço>-<commit>`               | Não                                      | rastreio                                        |
| `<serviço>-<canal>` (`api-stable`) | Sim                                      | só informativa; instalar pelo `pinnedReference` |

`<serviço>` ∈ `api`, `web`, `backup-agent`. As imagens trazem as labels OCI
`org.opencontainers.image.{version,revision,created,source}`; a da API grava também
`HOME_ERP_BUILD_*` no ambiente.

## 6. Acesso (decisão do proprietário necessária)

Para o OnPromise consultar o manifesto é preciso um **token GitHub fine-grained**
limitado a este repositório, permissão **Contents: Read-only** (inclui releases) e
sem escrita. Cria-o o proprietário; **nenhum token foi criado nem guardado por este trabalho**.
Guardar no Infisical/gestor de segredos do OnPromise, nunca em Git nem em logs.
O `SYSTEM_INFO_TOKEN` é por instalação, gerado em `gen-secrets.sh`, e também é segredo.

## 7. Publicar uma release (proprietário)

```bash
# 1. Preparar na main (via branch + merge)
node scripts/release/set-version.mjs 0.3.0      # ou 0.3.0-beta.1
#    editar CHANGELOG.md: renomear «Não lançado» para «[0.3.0] — AAAA-MM-DD»
#    acrescentar ao UPGRADE.md a secção «## [X.Y.Z]» com o que fazer ao atualizar
pnpm check:quick

# 2. Depois do merge na main, criar e empurrar o tag (ação do proprietário)
git tag v0.3.0 && git push origin v0.3.0

#    Sem terminal: em github.com/guiazca/home-erp/releases/new, escolher o tag novo e a main,
#    marcar «Set as a pre-release» e publicar. O workflow completa essa release no fim.

# 3. O workflow «Release» verifica, constrói, publica, confirma digests e cria a GitHub Release.
# 4. No fim, subir a main para a próxima versão de desenvolvimento:
node scripts/release/set-version.mjs 0.4.0-alpha.0
```

Canal development: Actions → Release → _Run workflow_ (a partir da `main`).
Falhas típicas e a sua causa: o tag não corresponde ao `package.json`; falta a
secção `## [X.Y.Z]` no CHANGELOG ou no UPGRADE.md (só estável); commit fora da `main`; tag de imagem já existente.
Secrets do repositório necessários: `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`.

## 8. Atualizar uma instalação existente para a 0.3.0

Só instruções: **nada disto foi executado em produção** por este trabalho.

> **Salto 0.1.0 → 0.3.0.** A instalação real do proprietário corre `api-0.1.0` (confirmado
> pelo Dashboard: endpoint de versão inexistente). Esse salto **inclui a 0.2.0**, cujas
> imagens nunca foram publicadas à parte, pelo que aplicam-se também as pendências de
> [11](11-pendente-validacao-0.2.0.md) — em especial:
>
> - **Serviço `backup-agent` novo** no `compose.prod.yaml`: precisa do ficheiro
>   `.env.backup-agent` (`./scripts/add-agent-token.sh`, que acrescenta `BACKUP_AGENT_TOKEN`
>   ao `.env` da API e cria o do agente) e de `BACKUP_HOST_DIR` (omissão `/srv/backups/home-erp`)
>   existente e gravável pelo uid 1000. Sem isto, o `up -d` falha.
> - **Migration `instance_settings`:** o administrador da instância passa a ser o utilizador
>   mais antigo; confirmar e **fechar o registo** (Configurações → Utilizadores).
> - **Parcelamentos:** a regra mudou (a 1.ª parcela entra na fatura do ciclo da compra); planos
>   antigos **não** são alterados automaticamente — ver [08](08-regra-parcelamentos.md).
> - `prisma migrate deploy` aplicará **todas** as migrations posteriores à 0.1.0, não só as
>   duas da 0.3.0. Antes de atualizar, conferir com `prisma migrate status` numa **cópia** da
>   base restaurada do backup (`restore-isolated.sh`), nunca na produção.
>
> Recomendado: ensaiar a atualização completa numa cópia (restauro isolado do backup real)
> antes de a fazer na produção.

A 0.3.0 traz, face à 0.2.0, duas migrations novas (`budget_lines_per_currency`, que troca o índice de orçamentos,
e `investments_registry`, que só **cria** tabelas); nenhuma apaga dados, mas **não são
revertidas automaticamente**.

Imagens: `guiazca/home-erp:{api,web,backup-agent}-0.3.0` (digests no `manifest.json` da
release `v0.3.0`). Obter o digest da API de §3 e anotá-lo.

### 8.1 Segredos (antes de tocar na stack)

1. A API lê **`SYSTEM_INFO_TOKEN`** (o nome exato; ≥ 32 caracteres). O Infisical tem
   `HOME_ERP_SYSTEM_INFO_TOKEN`, que é o nome que o **Dashboard** usa. O valor tem de ser o
   mesmo, mas a API só o vê se o `.env` renderizado tiver a chave `SYSTEM_INFO_TOKEN`.
   Criar essa chave na pasta `/home-erp` do Infisical (mesmo valor), ou acrescentá-la ao `.env` da API.
2. **Atenção:** o modelo `deploy/infisical/home-erp.env.tmpl` escreve **todas** as chaves da
   pasta `/home-erp` no `.env` da API. Por isso **`HOME_ERP_GITHUB_TOKEN` e os restantes
   `HOME_ERP_*` do Dashboard não podem estar nessa pasta** (o token GitHub acabaria no
   ambiente do contentor da API). Mantê-los numa pasta/caminho diferente, lida só pelo Dashboard.
   (Não verifiquei como o vosso Agent está configurado; confirmar antes de reiniciar.)
3. `HOME_ERP_SYSTEM_INFO_URL` (Dashboard) = `<base do ERP>/api/v1/system/version`, onde
   `<base>` é o endereço **por onde o Dashboard alcança o nginx do ERP** (porta `WEB_PORT`,
   omissão 8080; por omissão publicada só em `127.0.0.1`, por isso o Dashboard, se estiver
   noutro contentor/máquina, precisa de `WEB_BIND` com o IP da LAN ou de passar por um
   proxy/domínio). Esse endereço **não está no repositório**; define-o quem conhece a rede.
   Ex.: `http://192.168.x.y:8080/api/v1/system/version`.

### 8.2 Atualização

```bash
cd <diretório da instalação>/deploy
./scripts/backup.sh                       # OBRIGATÓRIO; verificar: ./scripts/verify-backup.sh <conjunto>
git fetch --tags && git checkout v0.3.0   # traz o compose.prod.yaml e os scripts da 0.3.0
# (ou copiar deploy/ da release; o compose novo passa HOME_ERP_IMAGE_DIGEST à API)
export HOME_ERP_VERSION=0.3.0
export HOME_ERP_API_IMAGE_DIGEST=sha256:<digest da api no manifest.json>
docker compose -f compose.prod.yaml pull
docker compose -f compose.prod.yaml up -d
docker compose -f compose.prod.yaml logs api | grep -i -E "migrat|error"
```

Manter `ENV_FILE` / `BACKUP_AGENT_ENV_FILE` / `BACKUP_HOST_DIR` como já estão definidos na instalação.

### 8.3 Validar

```bash
curl -fsS -H "Authorization: Bearer $SYSTEM_INFO_TOKEN" http://<base>/api/v1/system/version
# esperado: "version":"0.3.0","channel":"stable", commit e image.digest = manifest.json da v0.3.0
curl -s -o /dev/null -w "%{http_code}\n" http://<base>/api/v1/system/version   # esperado 401
docker compose -f compose.prod.yaml ps    # tudo healthy
node scripts/audit-functional.mjs http://<base>   # opcional, usa utilizadores de teste: só em instalação de ensaio
```

Depois, no Dashboard: com `installed.version == manifest.version` deve aparecer «atualizado».

### 8.4 Rollback

Para a passagem da 0.3.0 à versão seguinte, o procedimento ensaiado está em [18](18-atualizacao-e-rollback.md).

Voltar `HOME_ERP_VERSION` à versão anterior **só é seguro** se as migrations novas forem
compatíveis com o código antigo; como não são revertidas, o caminho seguro é **restaurar o
backup feito no passo 8.2** (`recover.sh`, ver [09](09-backup-e-restauracao.md)). O restauro
real nunca foi executado nesta instalação: ensaiá-lo (`restore-isolated.sh`) antes de depender dele.

## Verificação e limites

**O que a release exige (decisão DE-4, 27/11/2026):** o job de verificação corre,
no _commit_ a publicar, _secret scan_, lint, _typecheck_, testes unitários e de
release e o [passo de integração](../../scripts/ci-integration.sh) (migrations
numa base vazia, _drift_ do _schema_ e testes de integração). `publish` depende
dele. **Ainda não foi exercitado numa release.** Restauro, imagens, _smokes_ e
_browser_ continuam manuais ([cobertura](../engineering/02-cobertura-dos-testes.md)).

**Execução real (24/11/2026, canal development):** workflow
[Release #45432830493](https://github.com/guiazca/home-erp/actions/runs/45432830493),
commit `096079e`, versão `0.3.0-alpha.1`, dispararam-se pela `main`; os três jobs
(verificar, publicar, release) terminaram com sucesso à primeira.

| Verificação                                                                                 | Resultado                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Digests do manifesto × Docker Hub (`api`, `web`, `backup-agent`)                            | Coincidem; `api-development` aponta para o mesmo digest da `api-0.3.0-alpha.1`                                                                                              |
| Release `channel-development` (pré-lançamento) com `manifest.json` e `manifest.json.sha256` | Criada; `sha256sum -c` → OK                                                                                                                                                 |
| Download do manifesto via API REST com token GitHub                                         | OK (§3). Sem token: `404` (repositório privado)                                                                                                                             |
| `/releases/latest`                                                                          | `404` **no momento deste ciclo de development (24/11), antes da Stable.** Desde o ciclo Stable (abaixo), `/releases/latest` aponta para `v0.3.0`                            |
| Imagem da API publicada, obtida pelo `pinnedReference` e executada                          | `GET /api/v1/system/version` devolve versão, canal, commit e nº de build **iguais ao manifesto**; `image.digest` (injetado) igual ao digest do manifesto; sem token → `401` |

O token usado no teste foi o do `gh` do proprietário (scope `repo`, mais largo do que o
necessário). O token só de leitura recomendado em §6 **não foi criado nem testado**.

**Ciclo completo Beta → Stable (24/11/2026):**

| Passo                                                                                                                                 | Resultado                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Verificação antes da Beta (base descartável): `check:quick`, `pnpm smoke` (todos os smokes + auditoria 172), integração PostgreSQL 57 | 0 falhas                                                                                                                                                                             |
| Beta `v0.3.0-beta.1` ([run 45444533820](https://github.com/guiazca/home-erp/actions/runs/45444533820))                                | Release de pré-lançamento; manifesto = manifesto de `channel-beta`; SHA256 OK; digests × Docker Hub coincidem; commit do manifesto = commit da tag; `/releases/latest` continuou 404 |
| Stack `compose.prod.yaml` com as imagens **beta publicadas** (linux/amd64 emulado), base nova                                         | Migrations aplicadas do zero; `/system/version` correto (com `image.digest` via compose); backup/restauro isolado **136/136**; auditoria funcional 172/172                           |
| Stable `v0.3.0` ([run 45447741344](https://github.com/guiazca/home-erp/actions/runs/45447741344))                                     | `/releases/latest` → `v0.3.0` (não pré-lançamento); SHA256 OK; digests coincidem; commit do manifesto = commit da tag; `api-stable` = digest da `api-0.3.0`                          |

**Ciclo Stable 1.0.0 (14/12/2026):**

Tag `v1.0.0` no commit `65d2a8e` da `main` ([run 49336053033](https://github.com/guiazca/home-erp/actions/runs/49336053033)). Os três jobs terminaram com sucesso: verificação e decisão de versão, build e publicação das imagens, manifesto e GitHub Release.

| Imagem (`linux/amd64`) | Digest publicado                                                          |
| ---------------------- | ------------------------------------------------------------------------- |
| `api-1.0.0`            | `sha256:6bd7a642fb06bb91a5c2a49b7758313fd7f70c96872318748a92f3125a2f547e` |
| `web-1.0.0`            | `sha256:222698c4f096889f6e4c58b4ff3fd49159b5af78c4f35031311693dc34ae4720` |
| `backup-agent-1.0.0`   | `sha256:ebc4a847ec88260050cc982ddd89141465d27844dc6afeeb9ad1723d8f0b89da` |

Os digests coincidem no log do push e no `manifest.json` (canal `stable`, versão `1.0.0`). `/releases/latest` devolve `v1.0.0`, que não é draft nem pré-lançamento.

Verificação antes da publicação: `pnpm secret-scan`, lint, typecheck, testes unitários, integração com migrations e drift (no CI da release), e o E2E de browser (`scripts/e2e/run.mjs`) com 66 verificações e 0 falhas numa base descartável vazia. Duas correções de scripts de teste foram integradas antes: [#214](https://github.com/guiazca/home-erp/pull/214) (expectativas de importação e cartões alimentação) e [#215](https://github.com/guiazca/home-erp/pull/215) (percurso E2E que não confirmava o emparelhamento de fatura). Nenhuma alterava código de produto nem regras de negócio.

**Ainda não verificado nesta publicação:**

- Não foi feito `docker pull` das imagens para confirmar os digests de forma independente; a confirmação assenta nos logs do próprio workflow.
- A stack `compose.prod.yaml` não foi executada com as imagens `1.0.0`.
- A atualização de uma instalação real (§8) não foi feita, nem o restauro numa instalação real.
- Nenhum contacto com OnPromise, Proxmox ou produção.

Durante a verificação corrigiu-se um defeito do teste `scripts/test-backup-restore.mjs`
(contava utilizadores antes de registar o segundo; só falhava numa stack nova).

**Ainda não verificado:**

- A atualização de uma instalação **real** (§8) não foi executada; nem o restauro numa instalação real.
- A stack `compose.prod.yaml` não foi executada com estas imagens (só a API, contra um PostgreSQL descartável); a imagem é `linux/amd64`, executada aqui sob emulação em `arm64`.
- O manifesto não é assinado; a integridade assenta em HTTPS, GitHub e nos digests.
- Não há atualização automática, notificação nem política de «versão mínima suportada».
- Nenhum contacto com o OnPromise, Proxmox ou produção foi feito.
