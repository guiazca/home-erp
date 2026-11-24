# Contrato de releases e versão instalada

**Versão do contrato:** `schemaVersion: 1` · **Data:** 24 de novembro de 2026
**Decisão:** [ADR-0016](../decisions/ADR-0016-release-management.md)
**Consumidor previsto:** Dashboard do OnPromise (comparar versão instalada × última publicada).

> Descreve o que está implementado e foi exercitado no GitHub/Docker Hub. O que **não foi verificado**
> está na secção [Verificação e limites](#verificação-e-limites) — lê-la antes de integrar.

---

## 1. Versionamento e canais

Semantic Versioning 2.0.0. O canal deduz-se **só** da versão:

| Versão | Canal | Exemplo | Tag Git | Release no GitHub |
| --- | --- | --- | --- | --- |
| `X.Y.Z` | `stable` | `0.3.0` | `v0.3.0` | `v0.3.0` (marcada «Latest») |
| `X.Y.Z-beta.N` | `beta` | `0.3.0-beta.2` | `v0.3.0-beta.2` | `v0.3.0-beta.2` (pré-lançamento) + rolante `channel-beta` |
| `X.Y.Z-alpha.N` | `development` | `0.3.0-alpha.57` | — (sem tag) | só a rolante `channel-development` (pré-lançamento) |

Nenhuma outra forma é válida (`rc`, `dev`, `+build`…). Na `development`, `N` é o
número da execução do workflow, por isso cresce sempre.

Ordem de precedência (semver §11): `0.3.0-alpha.9 < 0.3.0-alpha.10 < 0.3.0-beta.1 < 0.3.0 < 0.3.1`.

## 2. Versão instalada — `GET /api/v1/system/version`

| | |
| --- | --- |
| **URL (produção)** | `http://<anfitrião>:8080/api/v1/system/version` (o nginx do pacote `deploy/` faz proxy de `/api/`). A API não publica porta própria. |
| **Autenticação** | `Authorization: Bearer <SYSTEM_INFO_TOKEN>` |
| **Sem token configurado na instalação** | `404` (o endpoint não existe) |
| **Token em falta ou errado** | `401` (`application/problem+json`) |
| **Cache** | `Cache-Control: no-store` |
| **Durante um restauro de backup** | `503` (manutenção; tentar mais tarde) |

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
{ "type": "https://home-erp.local/problems/unauthorized", "title": "Não autenticado", "status": 401, "detail": "Token inválido.", "correlationId": "…" }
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

| Canal | Release a consultar |
| --- | --- |
| `stable` | `GET https://api.github.com/repos/guiazca/home-erp/releases/latest` |
| `beta` | `GET https://api.github.com/repos/guiazca/home-erp/releases/tags/channel-beta` |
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

| Tag | Mutável? | Uso |
| --- | --- | --- |
| `<serviço>-<versão>` (`api-0.3.0`) | **Não** — o workflow recusa sobrescrever | instalar |
| `<serviço>-<commit>` | Não | rastreio |
| `<serviço>-<canal>` (`api-stable`) | Sim | só informativa; instalar pelo `pinnedReference` |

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
pnpm check:quick

# 2. Depois do merge na main, criar e empurrar o tag (ação do proprietário)
git tag v0.3.0 && git push origin v0.3.0

# 3. O workflow «Release» verifica, constrói, publica, confirma digests e cria a GitHub Release.
# 4. No fim, subir a main para a próxima versão de desenvolvimento:
node scripts/release/set-version.mjs 0.4.0-alpha.0
```

Canal development: Actions → Release → *Run workflow* (a partir da `main`).
Falhas típicas e a sua causa: o tag não corresponde ao `package.json`; falta a
secção `## [X.Y.Z]` no CHANGELOG (só estável); commit fora da `main`; tag de imagem já existente.
Secrets do repositório necessários: `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`.

## Verificação e limites

**Execução real (24/11/2026, canal development):** workflow
[Release #45432830493](https://github.com/guiazca/home-erp/actions/runs/45432830493),
commit `096079e`, versão `0.3.0-alpha.1`, dispararam-se pela `main`; os três jobs
(verificar, publicar, release) terminaram com sucesso à primeira.

| Verificação | Resultado |
| --- | --- |
| Digests do manifesto × Docker Hub (`api`, `web`, `backup-agent`) | Coincidem; `api-development` aponta para o mesmo digest da `api-0.3.0-alpha.1` |
| Release `channel-development` (pré-lançamento) com `manifest.json` e `manifest.json.sha256` | Criada; `sha256sum -c` → OK |
| Download do manifesto via API REST com token GitHub | OK (§3). Sem token: `404` (repositório privado) |
| `/releases/latest` | `404` — ainda não existe nenhuma release estável, como esperado |
| Imagem da API publicada, obtida pelo `pinnedReference` e executada | `GET /api/v1/system/version` devolve versão, canal, commit e nº de build **iguais ao manifesto**; `image.digest` (injetado) igual ao digest do manifesto; sem token → `401` |

O token usado no teste foi o do `gh` do proprietário (scope `repo`, mais largo do que o
necessário). O token só de leitura recomendado em §6 **não foi criado nem testado**.

**Ainda não verificado:**

- Canais **beta** e **stable** (tag empurrada, `gh release create`, `latest`): o caminho
  correu só em lógica e testes unitários; não foi exercitado. Não se publicou nenhuma release estável.
- A stack `compose.prod.yaml` não foi executada com estas imagens (só a API, contra um PostgreSQL descartável); a imagem é `linux/amd64`, executada aqui sob emulação em `arm64`.
- O manifesto não é assinado; a integridade assenta em HTTPS, GitHub e nos digests.
- Não há atualização automática, notificação nem política de «versão mínima suportada».
- Nenhum contacto com o OnPromise, Proxmox ou produção foi feito.
