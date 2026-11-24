# ADR-0016 — Versionamento semântico, canais e distribuição de releases

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-11-24 |
| **Gate** | Fora de Gate (iniciativa transversal ordenada pelo proprietário a 24/11/2026) |
| **Aprovador** | Proprietário |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

O Dashboard do OnPromise precisa de comparar a versão instalada do Home ERP com a
última versão oficialmente publicada. Até aqui existia apenas um workflow manual de
publicação de imagens: sem canais, sem endpoint de versão, sem manifesto, sem
changelog ligado a releases e sem o digest das imagens registado em lado nenhum.

## Decisão

1. **Uma versão por produto.** Semver 2.0.0, igual nos quatro `package.json`
   (`scripts/release/check.mjs` falha se divergirem). A fonte de verdade é o
   `package.json` da raiz.
2. **Três canais, decididos só pelo pré-lançamento:**
   `X.Y.Z` → `stable`; `X.Y.Z-beta.N` → `beta`; `X.Y.Z-alpha.N` → `development`.
   Qualquer outra forma (`rc`, `dev`, `+build`) é recusada. `alpha` e não `dev`
   porque a precedência semver ordena alfabeticamente: `alpha < beta`, mas
   `dev > beta`, o que faria uma build de desenvolvimento parecer mais recente
   do que um beta.
3. **Identidade da build gravada na imagem** (`HOME_ERP_BUILD_VERSION`, `_COMMIT`,
   `_NUMBER`, `_DATE`) e exposta por `GET /api/v1/system/version`, protegido por um
   token de serviço (`SYSTEM_INFO_TOKEN`); sem token configurado o endpoint não existe.
4. **Manifesto JSON** (`manifest.json`, `schemaVersion: 1`) gerado pelo pipeline e
   anexado à GitHub Release. Estável e beta têm release própria (`vX.Y.Z[-beta.N]`);
   cada canal não-estável tem também uma release rolante `channel-beta` /
   `channel-development`, sempre marcada como pré-lançamento para nunca ocupar o
   «latest». O manifesto contém os digests das imagens.
5. **Imagens** no repositório Docker Hub existente (`guiazca/home-erp`), com o
   esquema de tags já em uso: `<serviço>-<versão>` (imutável), `<serviço>-<commit>`
   e `<serviço>-<canal>` (móvel).
6. **Disparo:** tag Git `vX.Y.Z[-beta.N]` empurrada pelo proprietário, ou execução
   manual para o canal development. Nunca a cada commit. O workflow só publica o
   que está na `main` e passou secret-scan, lint, typecheck e testes.

## Alternativas consideradas

### Endpoint de versão público

Recusado: divulga a versão exata a qualquer cliente da rede, o que ajuda a
identificar instalações vulneráveis. O consumidor é um serviço conhecido, que pode
guardar um token.

### Manifesto num ficheiro versionado na `main`

Recusado: o pipeline teria de fazer commit na `main` (ou o proprietário a cada
release), e uma `main` protegida não o permite sem dar permissão de escrita ao
workflow. Assets de release resolvem o mesmo problema sem escrever no repositório.

### Digest no endpoint calculado pela própria API

Impossível: o digest identifica a imagem e só existe depois de ela ser construída;
não pode estar dentro dela. Quem instala conhece o digest que fez `pull` (e o
manifesto também) e fornece-o em `HOME_ERP_IMAGE_DIGEST`.

### Atualização automática

Fora de âmbito desta fase, por decisão do proprietário.

## Consequências

- A versão no `package.json` passa a ser mantida deliberadamente: após uma release
  estável, o primeiro commit seguinte sobe para a próxima `-alpha.0`.
- O manifesto não é assinado criptograficamente; a integridade assenta em HTTPS +
  GitHub + digests. Assinar (cosign) fica como evolução futura, a decidir.
- O repositório é privado ([ADR-0014](ADR-0014-repository-location-and-visibility.md)):
  o consumidor precisa de um token GitHub só de leitura.
