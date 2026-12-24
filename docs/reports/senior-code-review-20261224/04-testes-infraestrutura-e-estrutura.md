# Dia 4 — Testes, infraestrutura, estrutura e arquitetura

Execução de 24/12/2026 (antecipada, conforme o calendário do proprietário). **Nada foi corrigido,
executado nem alterado**: nenhum código, teste ou configuração. A suite de testes não foi executada,
e a suite E2E não foi executada (o reset de base de dados é proibido).

## Commit revisto

- `origin/main` = `8c52a2562464823aa13803e32012f82124831105`, igual ao dos dias 1, 1b, 2 e 3.
- Leitura feita numa worktree temporária só de leitura, em `origin/main`, removida no fim.

## Área revista e método

- **Lista de trabalho:** 334 ficheiros, enumerados com `git ls-tree -r` sobre `origin/main`:
  specs E2E e helpers (`apps/web/e2e`, 39 ficheiros), `apps/mcp-server` (23), CI, Docker, Compose,
  scripts (incluindo backup e restauro), configuração e manifestos (`package.json`, `tsconfig`,
  `vitest`, `eslint`, `prettier`, Dockerfiles, `.dockerignore`, `.env.example`), `apps/instagram-downloader`
  (14), módulos `game-deals`, `mail`, `price-tracking` e `video-downloads` (51), migrations (43),
  testes de integração fora de finanças e de plataforma (24, somados aos de finanças listados no
  complemento do dia 1b, ver secção de cobertura), e `apps/api/test/cross`.
- **Divisão:** 14 lotes de 7 a 46 ficheiros, lidos por subagentes em rondas de no máximo dois em paralelo.
  Cada subagente leu cada ficheiro do seu lote por inteiro com `Read` e devolveu a lista do que leu.
  Todos os 14 lotes declararam **leitura integral sem ficheiros por ler**.
- **Subagentes:** 14 execuções, todas só de leitura. Nenhum executou testes, scripts, Docker ou a base.
- **Sessão principal:** verificou no código os achados de severidade crítica e alta que se indicam na
  secção «Verificação pela sessão principal»; o restante é reportado pelo subagente e marcado como
  confirmado ou plausível, conforme o próprio subagente.

## Resumo do dia 4

- **423 achados:** 1 crítico, 26 altos, 147 médios e 249 baixos (a soma confere com os 14 ficheiros de
  achados).
- **O mais grave** é um teste de concorrência de backup que nunca pode falhar (L14-01, crítico, confirmado).
- **Padrão transversal, o mais recorrente:** verificações que passam sem verificar nada. Aparecem nos
  scripts de smoke, no teste de restauro concorrente, nos specs E2E que só olham para um rótulo e nos
  testes de isolamento que usam um id inexistente. Ver secção «Padrões recorrentes».
- **Estrutura:** os controladores de finanças `inbox`, `dashboard` e `categories` contêm consultas Prisma e
  transações (confirmado); nenhum dos 26 submódulos de finanças tem camada `infrastructure/`, ao contrário
  de `price-tracking` (confirmado); o `dashboard` lê tabelas de outros submódulos (confirmado).
- **Positivo:** não há `as any` nem `: any` em código de produção (os três resultados são comentários), não há
  `TODO`/`FIXME` esquecidos (os dois resultados são comentários com a palavra «TODOS»), e o domínio não importa
  `@prisma/client` (zero ocorrências em `domain/`).

## Verificação pela sessão principal

Verifiquei no código (leitura das linhas indicadas) os achados críticos e altos abaixo. Os restantes
altos são os de `findings-lot-*`, reportados pelo subagente com o estado que ele indicou.

| ID | Ficheiro:linha | Severidade reportada | Resultado da verificação |
| --- | --- | --- | --- |
| L14-01 | `scripts/test-restore-concurrency.mjs:133,165,182,210`; `scripts/lib/client.mjs:45-46` | crítico | **Confirmado.** `check(label, fn)` deixa `expected` com a função; `JSON.stringify(fn)` e `JSON.stringify(undefined)` dão `undefined`, pelo que `undefined === undefined` passa sempre. |
| L13-02 | `scripts/test-backup-restore.mjs:148` | alto | **Confirmado.** A asserção aceita `fromWeb === ''`; se `docker exec` não devolver nada, a verificação de isolamento passa. |
| L09-03 | `deploy/scripts/lib.sh:172` | alto | **Confirmado.** No modo docker, `run_compat` é só um `echo` que não verifica nada; o `restore-isolated` segue e marca o restauro como ensaiado. |
| L04 (dois altos) | `apps/api/test/integration/http/remaining-routes-http.itest.ts:244-251` | alto | **Confirmado.** O pedido usa `${RANDOM}` como id e a asserção é só `404`; o teste passa sem casa alheia alguma. Mesmo padrão em `:277-279`. |
| L01-01 | `.github/workflows/release.yml:129` | alto | **Confirmado por leitura do `if`.** Se `imagetools inspect` falhar por erro transitório do registo, o `if` não entra e o passo segue para publicação; a imutabilidade falha aberta. Impacto real depende do passo de publicação, não lido por mim. |
| L08-02 | `apps/web/e2e/screens/jornada.spec.ts:56-57` | alto | **Confirmado.** O passo «o painel reflete a conta» só verifica o rótulo «Saldo total», nunca o valor. |
| L11 (smoke de análise) | `scripts/smoke-test-analysis.sh:131-132` | alto | **Confirmado.** `jqv` devolve vazio quando o campo falta; `check` compara com `""`, e a verificação passa. |
| L10-19 | `scripts/audit-functional.mjs:8` | alto | **Reclassificado para médio.** O URL é argumento explícito (`process.argv[2]`, com `127.0.0.1` por omissão), e o script escreve dados inventados. Não há guarda de host local (que existe em `run.mjs`), mas o risco exige que alguém passe um URL externo de propósito. |
| L12-01 | scripts `smoke-test-*.sh/.mjs` (seis scripts) | alto | **Não confirmado na amostra.** Os `.sh` com zero chamadas `/finance/` (`account-card-management`, `analysis`) não mostram chamadas sem prefixo nas linhas que verifiquei; `/people`, `/members` e `/invites` existem sem prefixo e estão bem se o controlador não for de finanças. **A verificar** antes de qualquer correção. |
| L14-03 | `scripts/test-restore-concurrency.mjs:83-97` | alto | **Não confirmado.** As linhas 83-94 chamam `psql -h`, `pg_dump` e `echo` por `must()`, que parecem correr no host; não verifiquei o `must()` nem se há `docker exec` no `AGENT` antes de ele existir. **A verificar.** |
| L13-01 | `scripts/test-backup-restore.mjs:19,286-332` | alto | **Plausível.** O alvo vem de `BACKUP_HOST_DIR` (linha 19), que é um argumento obrigatório; a retenção aplica-se pela API do stack em teste. Não verifiquei se a API apaga fora de `BACKUP_HOST_DIR`. |

## Achados de estrutura e arquitetura (sessão principal)

Estes achados vêm da leitura própria e de contagens por grep. O prefixo `E` marca-os como deste dia.

### E-01 — Controladores de finanças fazem consultas Prisma e transações
- Ficheiros: `apps/api/src/modules/finance/inbox/inbox.controller.ts` (16 sítios: linhas 43, 56, 95, 103,
  163, 170, 178, 181, 230, 293, 328, 331, 375, 387, 415, 432, 448), `apps/api/src/modules/finance/dashboard/dashboard.controller.ts`
  (linhas 51, 100, 118, 169, 258, 299, 334), `apps/api/src/modules/finance/categories/categories.controller.ts` (linhas 17, 33, 55, 60, 76).
- Área: estrutura. **Severidade: médio.** **Estado: confirmado** (linhas lidas e contadas).
- Descrição: os controladores injetam `PrismaService` e fazem `findMany`, `findFirst`, `update`, `create`,
  `groupBy` e `$transaction` diretamente. O `inbox` decide estados, cria itens de revisão e lança transações.
  `AGENTS.md` diz «controllers não contêm regras de negócio» e «interface → application → domain → infrastructure».
- Cenário de falha: uma correção de regra de visibilidade de caixa de entrada tem de ser feita no controlador
  e não há um serviço que a teste isoladamente; a regra de isolamento por `householdId` está espalhada por
  dezenas de consultas diretas, sem um ponto único que a garanta.
- Recomendação: mover a lógica do `inbox` e do `dashboard` para um serviço de aplicação, e deixar o controlador
  só com validação e resposta. Começar pelo `inbox`, que tem as transações.

### E-02 — O dashboard lê tabelas de outros submódulos de finanças
- Ficheiro: `apps/api/src/modules/finance/dashboard/dashboard.controller.ts:100` (`financialAccount`, do módulo
  de contas), `:258` (`card`, do módulo de cartões), `:334` (`category`, do módulo de categorias), e `:118`, `:169`,
  `:299` (`posting`, do módulo de lançamentos).
- Área: estrutura. **Severidade: médio.** **Estado: confirmado** (leitura das linhas). Depende de considerar cada submódulo
  de `finance/` um módulo, como o `AGENTS.md` pede («nunca aceder a tabelas de um módulo a partir de outro»).
- Recomendação: o dashboard consumir os serviços de contas, cartões, categorias e lançamentos, ou uma projeção de leitura
  dona da própria tabela.

### E-03 — Camada `infrastructure/` aplicada só em `price-tracking`
- Verificação: dos 26 submódulos de `apps/api/src/modules/finance/`, nenhum tem pasta `infrastructure/`. Fora de finanças,
  só `price-tracking` a tem (`apps/api/src/modules/price-tracking/infrastructure/prisma-price-tracking.repository.ts`).
- Área: estrutura. **Severidade: médio** (manutenção). **Estado: confirmado** (contagem por `ls`).
- Descrição: a camada de acesso a dados está misturada com serviços e controladores (ver E-01). A regra do `AGENTS.md`
  é aplicar camadas «na medida da sua complexidade»: finanças é o módulo mais complexo (212 ficheiros) e é onde
  a mistura pesa mais. Não há ADR que escolha o contrário; a escolha é tácita.
- Recomendação: decidir por ADR se finanças adota a camada de infraestrutura ou se a regra de «sem Prisma no
  controlador» fica como única obrigação, e aplicar uma das duas de forma uniforme.

### E-04 — Acoplamento de finanças à plataforma (métrica, não analisada em detalhe)
- Contagem: 101 importações não-spec de `../…/finance/` ou `../…/platform/` dentro de `apps/api/src/modules`;
  51 delas partem de submódulos de `finance`, para `platform/`. Não verifiquei se apontam só para `platform/prisma`
  e `platform/shared` (dependências legítimas) ou para internos de autenticação.
- **Estado: métrica, não achado.** Recomendação: um script de fronteira (ver «Melhorias») que liste as importações
  por par de módulos, para decidir sobre a fronteira com base em números.

### E-05 — Sinais positivos de tipagem e de limpeza
- `as any` / `: any` em `apps/api/src/modules` e `platform` (não-spec): **zero em código**, três ocorrências em comentários.
- `TODO`/`FIXME` em `apps/api/src`: **zero em código**; as duas ocorrências são comentários com a palavra «TODOS».
- `@prisma/client` importado em pastas `domain/` (não-spec): **zero**.
- Estes sinais contrariam a expectativa de um código júnior; o problema da API está mais na camada (E-01 a E-03) do que na tipagem.

### E-06 — Esquema Prisma em seis ficheiros
- `apps/api/prisma/`: `schema.prisma` (configuração), `core.prisma`, `finance.prisma`, `mail.prisma`,
  `price-tracking.prisma`, `game-deals.prisma`. Migrations de 43 pastas, incluindo a de separação em esquemas
  (`20261223220000_multi_schema_split`).
- Achados relacionados já registados nos dias 1b e 2 (FIN-119, FIN-75, FIN-89), e nos achados L01-13, L01-15, L02-13, L02-16 de hoje.
  Não repito o conteúdo aqui; ficam no relatório final.

## Padrões recorrentes (dia 4)

1. **Verificação que não consegue falhar.** `check()` com função em vez de valor (L14-01); comparação com
   vazio que passa quando o campo falta (L11, `smoke-test-analysis.sh`); aceitar saída vazia como sucesso (L13-02);
   `expect(true)` e placeholders (L14-02, dia 2 L6-03). Afetam scripts, testes de restauro e de smoke.
2. **Isolamento testado com id inexistente.** `RANDOM` em vez de um registo real da casa alheia (L04 em
   `remaining-routes-http.itest.ts`); o mesmo padrão já registado no dia 1b (FIN-T20, FIN-T49, FIN-T77).
3. **E2E que só olham para o ecrã ou para um rótulo.** `jornada.spec.ts:56-57` (L08-02); `relatorio.spec.ts:58`
   (L08-03); dependências de ordem entre specs (L08-22, L09). Nenhum spec E2E de isolamento entre casas, com exceção
   da jornada (L08-04).
4. **Scripts de backup e restauro com checagem frágil.** `|| true` em passos destrutivos (L14-04); `run_compat`
   sem verificação no modo docker (L09-03, confirmado); `RESTORE` sem confirmação do alvo (L13-01, plausível).
5. **Mesmo nome, dois sítios.** Cópias de funções de produção nos testes em vez da função real (L13-11,
   `test-bkp021-collision.sh`).

## Qualidade dos testes (síntese do dia 4)

- Suite de integração: os altos de isolamento estão concentrados em `remaining-routes-http.itest.ts` (L04).
- Suite de scripts: o teste de concorrência de restauro (`test-restore-concurrency.mjs`) não pode falhar
  (L14-01 a L14-05); `test-backup-restore.mjs` tem asserções que passam sem saída (L13-02).
- E2E: specs de `transactions`, `jornada`, `relatorio` e `importar` com asserções menores do que o título
  promete (L08-02, L08-03, L08-22, L09); isolamento entre casas ausente na maioria das specs (L08-04).
- Guarda da base de testes: `database-guard.ts` valida o `hostname` e ignora a query string (L04, plausível;
  já registado no dia 2 como L4-06).

## Infraestrutura, CI, Docker e dependências (síntese do dia 4)

- **CI/release:** a verificação de imutabilidade de tags falha aberta (L01-01, confirmado por leitura do `if`).
- **Compose de produção:** `compose.prod.yaml:32` dá o ficheiro de ambiente inteiro ao serviço `postgres` (L09, reportado;
  não verifiquei a linha). Comparar com o princípio de menor privilégio.
- **Mitigações nginx:** as mitigações `sec-001` e `xff` descartam `/config.js` e `/themes/` mas usam `Host $host`,
  uma regressão face a `deploy/nginx.conf` (L09, reportado).
- **Dependências:** `pnpm-lock.yaml` **não foi lido** (ficheiro de lock, fora do âmbito de leitura por inteiro). Os
  manifestos `package.json` foram lidos. Não fiz análise de dependências desatualizadas, duplicadas ou desnecessárias;
  isso fica como limitação e melhoria.
- **Scripts de deploy:** `recover.sh` para a API antes de validar o destino e o backup (L09, reportado); `reconcile-access.sql`
  repõe palavras-passe antigas se o estado atual não for lido (L09, plausível).

## Melhorias propostas (dia 4), por relação benefício/esforço

1. **Corrigir `check()` e as asserções que passam sem valor** (L14-01, L13-02, L11): baixo esforço, alto benefício; reduz
   falsos verdes em toda a suite de scripts.
2. **Trocar `RANDOM` por um registo real da casa alheia nos testes de isolamento** (L04): baixo esforço.
3. **Guardar o `run_compat` do modo docker ou falhar explicitamente** (L09-03): baixo esforço, evita restauros
   marcados como ensaiados sem verificação.
4. **Script de fronteira entre módulos** (E-04): contar importações por par de módulos em CI, com falha se aparecerem
   pares novos. Esforço baixo, decide a fronteira com números.
5. **ADR de camadas em finanças** (E-03) e extrair a lógica do `inbox`, `dashboard` e `categories` (E-01, E-02).
6. **Specs E2E de isolamento entre casas** para documentos, família, investimentos, orçamento, recorrências, relatórios,
   serviços, regras e perfil (L08-04).

## Decisões registadas contra o código (dia 4)

- Os ADR não foram objeto de leitura própria nesta execução. O subagente do lote 05 referiu o ADR-0053 (download de vídeo):
  está «proposto, não aceite pelo proprietário» e o código já o liga (L05-01, alto). Isto é uma decisão pendente do
  proprietário, não um defeito do código; não confirmei o texto do ADR.
- Nenhuma contestação de ADR nova é feita aqui.

## Duplicados

- Não fiz uma comparação sistemática entre os achados dos 14 lotes. Os duplicados entre dias ficam para o relatório final.

## Cobertura e limitações do dia 4

- **SHA revisto:** `8c52a256` (ver acima).
- **Lidos por inteiro:** os 334 ficheiros da lista (tabela abaixo), por 14 subagentes, cada um com declaração de leitura integral.
- **Não lidos, nem nesta lista:** `pnpm-lock.yaml` (lock de dependências, não lido). Ficheiros de `apps/api/src/modules/finance/`,
  `platform/`, `apps/backup-agent/`, `apps/web/src/` e `packages/i18n/` ficam para os dias 1, 1b, 2 e 3 (ver secções de cobertura desses dias).
- **Testes de integração:** dos 130 ficheiros de `apps/api/test/integration/`, 24 estão nesta lista (não financeiros nem de plataforma).
  Os restantes são de finanças (lidos pelo dia 1b, que declara 352 ficheiros de finanças incluindo testes) ou de plataforma
  (lidos pelo dia 2). Não conferi nome a nome que todos os restantes estão cobertos por esses dias.
- **Não verificado:** nenhuma suite executada; nenhuma reprodução de E2E nem de scripts; nenhum acesso a Docker,
  base de dados ou serviços externos. Os achados marcados como plausível não foram reproduzidos.
- **Limitação de método:** os achados dos subagentes foram verificados apenas na amostra da tabela acima. Os outros altos
  e os médios e baixos estão como os subagentes os reportaram.
- **Dias em falta:** nenhum, à data desta escrita (ver README e o relatório final).

## Achados por lote (texto integral dos subagentes)

Os achados seguem abaixo tal como os subagentes os escreveram, com os IDs `L01-NN` a `L14-NN`
(um ID por achado; o campo «Estado» é o indicado pelo subagente). Os títulos e o texto não foram alterados.

### Lote 01 — achados do subagente


Código: worktree /private/tmp/claude-501/s/502352997080/scratchpad/wt-main (origin/main 8c52a256).
Todos os 32 ficheiros da lista foram lidos por inteiro com Read.
Caminhos abaixo relativos à raiz do worktree.

### L01-01 — Verificação de imutabilidade de tags falha aberta
- Ficheiro: .github/workflows/release.yml:129
- Área: CI
- Severidade: alto
- Descrição concreta: o passo "Recusar sobrescrever uma versão existente" usa `if docker buildx imagetools inspect ... >/dev/null 2>&1; then ... exit 1`. Qualquer falha do comando (autenticação no Docker Hub, rate limit, erro de rede, indisponibilidade) é tratada como "tag não existe". O passo deixa então de bloquear.
- Cenário de falha concreto: uma tag `api-X.Y.Z` já publicada e um erro transitório do registo na verificação. O passo passa e o `build-push-action` (linha 142, `push: true`) reescreve a tag de versão, o que a própria regra do ficheiro (linhas 124-125) diz nunca acontecer.
- Estado: confirmado (linha 129 lida; o comentário das linhas 124-125 afirma imutabilidade).
- Recomendação: distinguir "manifest unknown" (código de erro específico do registo) de outros erros, e falhar em qualquer erro que não seja "não encontrado". Acrescentar um teste que simule erro do registo.

### L01-02 — Checkout no release persiste credenciais
- Ficheiro: .github/workflows/release.yml:117 e :235
- Área: CI
- Severidade: baixo
- Descrição concreta: os checkouts dos jobs `publish` e `release` não definem `persist-credentials: false`. O ci.yml define-o em todos os checkouts (ex.: ci.yml:53, 85). O job `release` tem `permissions: contents: write` (linhas 228-229), pelo que o token de escrita fica gravado em `.git/config` e está disponível aos passos seguintes, que executam scripts do repositório (linhas 255-257) e comandos `gh`.
- Estado: confirmado (linhas lidas).
- Recomendação: adicionar `with: persist-credentials: false` aos dois checkouts; nos passos que precisam de push/gh usar `GH_TOKEN` explícito, como já se faz em `GH_TOKEN: ${{ github.token }}` (linha 233).

### L01-03 — Dependabot não monitoriza imagens Docker
- Ficheiro: .github/dependabot.yml:1 (ausência de entrada `package-ecosystem: docker`; entradas existentes em :3 e :16)
- Área: config
- Severidade: médio
- Descrição concreta: só existem ecossistemas `github-actions` e `npm`. As imagens base de `deploy/Dockerfile.api`, `deploy/Dockerfile.web` e `deploy/Dockerfile.backup-agent` (FROM ${NODE_IMAGE}, ${PG_IMAGE}, ${NGINX_IMAGE}, p.ex. deploy/Dockerfile.api:8, deploy/Dockerfile.backup-agent:24) nunca recebem PR de atualização, mesmo que as tags sejam versões fixas.
- Cenário de falha concreto: uma imagem base com CVE publicada não gera qualquer PR de atualização; a equipa só a descobre manualmente.
- Estado: confirmado (ausência verificada no ficheiro; FROM lido via grep em deploy/).
- Recomendação: acrescentar entrada `package-ecosystem: docker` com `directory: "/deploy"` (ou a raiz, conforme onde estão os Dockerfiles) e agrupamento semanal, respeitando o bloqueio de majors já usado para Actions.

### L01-04 — Atualizações major de Actions ignoradas em silêncio
- Ficheiro: .github/dependabot.yml:9-11
- Área: CI
- Severidade: baixo
- Descrição concreta: `ignore: dependency-name "*" update-types: ["version-update:semver-major"]` aplica-se também a atualizações de segurança de Actions de major. O comentário (linhas 7-8) justifica a decisão para atualizações de funcionalidade, mas o bloqueio não distingue patches de segurança.
- Cenário de falha concreto: uma Action com correção de segurança numa major nova não gera PR; o ciclo de revisão manual depende de lembrança.
- Estado: confirmado.
- Recomendação: manter o bloqueio, mas registar uma verificação periódica manual explícita (ou um alerta), em vez de depender de lembrança.

### L01-05 — .dockerignore com lacunas de segredos e dados
- Ficheiro: .dockerignore:6-10
- Área: Docker
- Severidade: baixo
- Descrição concreta: `.env*` é excluído em qualquer nível (linhas 6-7), mas não há padrões para `.npmrc`, `*.pem`, `*.key`, `*.p12`, `*.dump` ou `*.sql`. `data/` e `backups/` (linhas 9-10) estão ancorados à raiz: em .dockerignore um padrão sem `**/` só corresponde na raiz, por isso `apps/**/data/` ou `apps/**/backups/` entram no contexto de build.
- Cenário de falha concreto: um `COPY . .` num Dockerfile com um `.npmrc` com token, ou uma base de dados/backup de teste dentro de um subdiretório, fica numa camada da imagem.
- Estado: plausível (depende de como os Dockerfiles copiam o contexto, que não foi lido; a ausência de `.npmrc` na raiz foi verificada).
- Recomendação: acrescentar `**/.npmrc`, `**/*.pem`, `**/*.key`, `**/*.p12`, `**/*.dump`, `**/*.sql`, `**/data/` e `**/backups/`.

### L01-06 — Hook de pre-commit verifica o working tree, não o índice
- Ficheiro: .husky/pre-commit:9
- Área: scripts
- Severidade: baixo
- Descrição concreta: `prettier --check` recebe os nomes dos ficheiros em stage e lê a versão do working tree. Um ficheiro com stage parcial (alterações não preparadas) pode passar enquanto o conteúdo indexado não está formatado.
- Cenário de falha concreto: `git add -p` deixa no índice uma versão não formatada; o hook aprova; o commit entra não formatado e o `format:check` do CI falha depois.
- Estado: plausível (comportamento do prettier com ficheiros parcialmente preparados; não testado, por regra de só leitura).
- Recomendação: validar o blob indexado (`git show :path | prettier --stdin-filepath path --check`) ou usar `git stash --keep-index` antes da verificação.

### L01-07 — Hook de integração não valida o alvo de TEST_DATABASE_URL
- Ficheiro: .husky/pre-commit-integration-tests:7-15
- Área: scripts
- Severidade: médio
- Descrição concreta: o script corre `npx vitest run` de testes de integração contra qualquer base indicada em `TEST_DATABASE_URL`, sem verificar o nome da base nem o host. Não há validação de que o alvo não é a base de desenvolvimento com dados pessoais reais. O script não usa `set -e` nem valida o alvo, ao contrário de scripts/ci-integration.sh:5 (que usa `set -euo pipefail`).
- Cenário de falha concreto: um developer com `TEST_DATABASE_URL` apontada à base de desenvolvimento com dados reais; os testes de integração que limpam tabelas apagam esses dados no commit.
- Estado: plausível (o comportamento destrutivo dos testes não foi verificado; a falta de guarda está confirmada no script).
- Recomendação: exigir um nome de base com marcador de teste (ex.: sufixo `_test`) e recusar hosts que não sejam localhost antes de correr.

### L01-08 — Script db:reset com --force sem confirmação do alvo
- Ficheiro: apps/api/package.json:26
- Área: scripts
- Severidade: médio
- Descrição concreta: `"db:reset": "prisma migrate reset --force"` apaga e recria a base indicada por `DATABASE_URL` sem confirmação, sem verificação do alvo e sem guarda visível neste ficheiro.
- Cenário de falha concreto: execução com `.env` apontado à base de uso real. O AGENTS.md exige confirmação de host, base e projeto Compose antes de qualquer operação destrutiva.
- Estado: plausível (pode existir guarda noutro sítio, p.ex. prisma config ou um wrapper; não foi verificado, por estar fora do lote).
- Recomendação: envolver o comando num script que confirme o nome da base e recuse alvos que não sejam de teste; ou remover `--force`.

### L01-09 — Prisma CLI em dependencies de runtime
- Ficheiro: apps/api/package.json:42
- Área: dependências
- Severidade: baixo
- Descrição concreta: `"prisma": "^6.19.3"` está em `dependencies` e não em `devDependencies`. O CLI passa a ser instalado no conjunto de dependências de produção.
- Cenário de falha concreto: a imagem de runtime inclui o CLI do Prisma, com mais superfície de ataque e tamanho, mesmo que só `@prisma/client` seja necessário em runtime. O efeito real depende da etapa `prod-deps` de deploy/Dockerfile.api:30, não lida.
- Estado: confirmado (linha lida); efeito na imagem plausível.
- Recomendação: mover `prisma` para `devDependencies` se as migrações em produção correrem a partir de um passo de build que o inclua, ou documentar a razão.

### L01-10 — Política de versões inconsistente nas dependências
- Ficheiro: apps/api/package.json:31-63 (carets) e :45 (`"unpdf": "3.1.0"`), :56 (`"@vitest/coverage-v8": "4.1.12"`) versus :63 (`"vitest": "^4.1.12"`)
- Área: dependências
- Severidade: baixo
- Descrição concreta: todas as dependências de runtime usam intervalos caret (`argon2 ^0.45.3`, `@prisma/client ^6.19.3`, `@nestjs/core ^11.2.14`, etc.), enquanto `unpdf` (um parser de PDF que trata documentos financeiros) está fixo em `3.1.0` e `@vitest/coverage-v8` fixo, mas `vitest` está em caret. Não há política documentada.
- Cenário de falha concreto: um `pnpm update` sem lockfile promove uma minor de `argon2` ou de `@prisma/client` sem revisão. A mitigação atual é `--frozen-lockfile` no CI, o que reduz o risco mas não o elimina para instalações locais.
- Estado: confirmado.
- Recomendação: escolher uma política (exatas para runtime ou carets com lockfile) e aplicá-la de forma uniforme; documentá-la.

### L01-11 — .env.example com defaults de desenvolvimento e log de depuração
- Ficheiro: .env.example:13 (NODE_ENV=development) e :15 (API_LOG_LEVEL=debug)
- Área: config
- Severidade: baixo
- Descrição concreta: o ficheiro de exemplo, copiado para uma instalação, deixa log em nível `debug` e ambiente `development`. Não há aviso explícito de que estes valores não servem para produção.
- Cenário de falha concreto: a cópia para a máquina Proxmox futura mantém `debug`; mensagens de depuração podem incluir dados sensíveis se o código as emitir (não verificado neste lote).
- Estado: plausível.
- Recomendação: acrescentar um comentário no topo com valores de produção esperados ou um aviso explícito; confirmar com o código que o nível debug não regista segredos.

### L01-12 — Imagens da API e da web só são construídas na publicação
- Ficheiro: .github/workflows/ci.yml:21 (comentário "Docker image tests stay local") e .github/workflows/release.yml:135-170
- Área: CI
- Severidade: baixo
- Descrição concreta: em PR só se constrói a imagem do backup-agent (ci.yml:219-220). Os Dockerfiles da API e da web (deploy/Dockerfile.api, deploy/Dockerfile.web) só são construídos no workflow de release, depois de uma tag.
- Cenário de falha concreto: uma alteração que quebra o build da imagem da API passa todos os checks do PR e só falha quando o owner empurra a tag.
- Estado: confirmado.
- Recomendação: acrescentar, pelo menos, um build sem push das imagens API e web no CI de PR quando o scope indicar alteração de deploy.

### L01-13 — Role de membership com DEFAULT 'OWNER' e sem CHECK
- Ficheiro: apps/api/prisma/migrations/20260808161251_init/migration.sql:87
- Área: migrations
- Severidade: médio
- Descrição concreta: `"role" TEXT NOT NULL DEFAULT 'OWNER'` atribui o papel mais alto a qualquer INSERT que omita `role`. Não há CHECK nem tipo enumerado: qualquer string é aceite. Em contraste, `household_invites.role` (20261126180000:43) usa `DEFAULT 'MEMBER'`.
- Cenário de falha concreto: um caminho de código que cria uma membership sem definir `role` (p.ex. um novo fluxo de convite ou de migração) concede OWNER sem decisão explícita; um valor como 'ADMIN ' com espaço ou minúsculas passa sem erro e a autorização pode não o reconhecer.
- Estado: confirmado (linha 87 lida; ausência de CHECK verificada por grep).
- Recomendação: remover o DEFAULT (o INSERT exige valor explícito), acrescentar CHECK (`"role" IN (...)`) ou tipo enumerado, num migration aditivo (sem alterar a init já aplicada).

### L01-14 — Chave de idempotência de transações única a nível global
- Ficheiro: apps/api/prisma/migrations/20260808161251_init/migration.sql:710
- Área: migrations
- Severidade: médio
- Descrição concreta: `CREATE UNIQUE INDEX "transactions_idempotencyKey_key" ON "transactions"("idempotencyKey")` é único entre todos os households. Em contraste, `calendar_events_householdId_idempotencyKey_key` (20261126210000:46) é por household.
- Cenário de falha concreto: uma chave previsível (p.ex. derivada de data e valor) criada por um household bloqueia a mesma chave noutro household (erro 409), o que é um problema de isolamento e pode servir de oráculo sobre a existência de uma chave noutro household.
- Estado: plausível (depende de como as chaves são geradas, que não foi verificado; a unicidade global está confirmada).
- Recomendação: criar um índice único em `("householdId", "idempotencyKey")` numa migration aditiva e garantir que as chaves são escopadas por household na aplicação.

### L01-15 — outbox_events sem FK para households nem índice por household
- Ficheiro: apps/api/prisma/migrations/20260808161251_init/migration.sql:638-653 (tabela) e :836 (único índice)
- Área: migrations
- Severidade: médio
- Descrição concreta: `outbox_events.householdId` é NOT NULL mas não tem FK para `households` (nenhuma migration lida adiciona essa FK; a única alteração a outbox_events encontrada por grep é `SET SCHEMA` em apps/api/prisma/migrations/20261223220000_multi_schema_split/migration.sql:22, fora deste lote) e não tem índice começado por `householdId`. Todas as outras tabelas com `householdId` têm FK em CASCADE.
- Cenário de falha concreto: apagar um household deixa eventos órfãos na outbox com dados desse household; consultas filtradas por household fazem scan completo.
- Estado: confirmado para o lote (ausência verificada); a migration multi_schema_split não foi lida e pode alterar o cenário.
- Recomendação: confirmar na migration multi_schema_split se a FK existe; se não existir, acrescentar FK em CASCADE e índice `(householdId, ...)` numa migration aditiva.

### L01-16 — FKs de finanças sem índice
- Ficheiros: apps/api/prisma/migrations/20260808161251_init/migration.sql:869 (transactions.merchantId), :884 (transactions.billId), :896 (postings.exchangeRateId), :860 (categories.parentId), :905 (cards.accountId), :950 (contracts.providerId), :959 (bills.contractId), :995 (discrepancies.billId), :989 (budget_lines.categoryId), :932-938 (recurring_rules.accountId/categoryId/contractId), :968 e :971 (import_batches.accountId/fileId), :1007 (attachments.fileId); e apps/api/prisma/migrations/20261126150000_contract_terms/migration.sql:11-12 (contracts.categoryId)
- Área: migrations
- Severidade: médio
- Descrição concreta: estas colunas têm FK sem índice (a lista de CREATE INDEX em init:701-722 não inclui merchantId nem billId de transactions, por exemplo). Em PostgreSQL, apagar ou atualizar a linha pai obriga a um scan da tabela filha, e as ações ON DELETE (SET NULL/CASCADE/RESTRICT) fazem o mesmo.
- Cenário de falha concreto: apagar um merchant, uma fatura (bill) ou uma conta com muitas transações provoca scan completo de `transactions`; com volume de anos de movimentos, a operação fica lenta e bloqueia.
- Estado: confirmado (ausência de índice verificada nos CREATE INDEX lidos).
- Recomendação: acrescentar índices nestas colunas numa migration aditiva; começar pelas que têm ON DELETE com ação (transactions.billId, merchantId, cards.accountId, categories.parentId).

### L01-17 — FKs de pessoas e calendário sem índice
- Ficheiros: apps/api/prisma/migrations/20261126180000_people_profiles/migration.sql:101 (transactions.responsiblePersonId), :104 (recurring_rules.responsiblePersonId), :107 (contracts.holderPersonId), :110 (contracts.responsiblePersonId), :113 (investment_portfolios.holderPersonId), :92 (household_invites.personId); apps/api/prisma/migrations/20261126210000_financial_calendar/migration.sql:55 (calendar_events.personId)
- Área: migrations
- Severidade: baixo
- Descrição concreta: FK para `people` sem índice nas colunas filhas. (`financial_accounts.holderPersonId` tem índice em :80 e `household_memberships.personId` tem índice único em :77; não entram aqui.)
- Cenário de falha concreto: apagar uma pessoa (SET NULL) obriga a scan das tabelas filhas; efeito pequeno enquanto os volumes forem pequenos.
- Estado: confirmado.
- Recomendação: acrescentar índices junto com o achado L01-16 numa única migration aditiva.

### L01-18 — Cadastro público aberto por defeito em instalações novas
- Ficheiro: apps/api/prisma/migrations/20261122090000_instance_settings/migration.sql:7
- Área: migrations
- Severidade: médio
- Descrição concreta: `"registrationOpen" BOOLEAN NOT NULL DEFAULT true`. O comentário (linhas 19-21) justifica manter aberto nas instalações existentes, mas o DEFAULT também se aplica a qualquer instalação nova: quem alcançar a API pode criar uma conta até o administrador fechar o cadastro.
- Cenário de falha concreto: uma instalação nova exposta na rede antes de o administrador configurar o cadastro aceita registos de terceiros num ERP com dados financeiros e familiares.
- Estado: confirmado (linha 7 lida).
- Recomendação: manter `true` apenas para a linha criada pela migration de instalações existentes e usar `false` como DEFAULT (ou exigir a criação de administrador antes de abrir o cadastro).

### L01-19 — Migration reescreve status de faturas de cartão já existentes
- Ficheiro: apps/api/prisma/migrations/20261126250000_card_credit_carry/migration.sql:27-36
- Área: migrations
- Severidade: médio
- Descrição concreta: o bloco DO faz `UPDATE card_statements SET "creditBroughtForward", "creditApplied", status = CASE ... 'PAID' / 'PARTIALLY_PAID' ... END` sobre faturas já existentes, sem registo em `audit_events` nem em `transaction_revisions`.
- Cenário de falha concreto: uma fatura marcada como OPEN ou CLOSED passa a PAID por causa de um crédito antigo, sem rasto de auditoria; o AGENTS.md proíbe reescrever silenciosamente um registo financeiro já contabilizado. O comentário (linhas 6-8) documenta a intenção, mas não há rasto.
- Estado: confirmado (linhas lidas; o efeito sobre dados reais depende do estado da base do owner).
- Recomendação: confirmar com o owner que a migration já foi aplicada e aceite; para novas migrações de backfill financeiro, gravar um evento de auditoria por fatura alterada.

### L01-20 — Backfill de bill_payments pode falhar com linhas de postings divididas
- Ficheiro: apps/api/prisma/migrations/20261126200000_bill_payments/migration.sql:26-31 (INSERT e JOIN em postings) e :12 (PRIMARY KEY id)
- Área: migrations
- Severidade: médio
- Descrição concreta: o INSERT usa `"id" = t."id"` e junta `postings` com `categoryId IS NOT NULL AND currency = b.currency AND amount > 0`. Se uma transação tiver mais do que um posting que cumpra o filtro (p.ex. uma débito dividido por categorias), o mesmo `id` é inserido mais de uma vez e viola a PRIMARY KEY, e a migration aborta. O montante usado é o de um posting, não a soma.
- Cenário de falha concreto: uma base com um débito de fatura dividido em duas categorias na moeda da fatura faz a migration falhar; numa base com dados reais a migration fica a meio.
- Estado: plausível (depende de existirem transações com postings múltiplos na moeda da fatura; a condição do JOIN está confirmada).
- Recomendação: agregar por transação (`SUM(p.amount)`) antes do INSERT e confirmar o comportamento com uma cópia da base em ambiente de desenvolvimento. Não alterar a migration já aplicada; se for necessário corrigir, usar migration nova.

### L01-21 — Unicidade de ativos de investimento não cobre código nulo
- Ficheiro: apps/api/prisma/migrations/20261122190145_investments_registry/migration.sql:26 (code nullable) e :50 (índice único)
- Área: migrations
- Severidade: baixo
- Descrição concreta: `"code" TEXT` é nullable e o índice único `(householdId, assetClass, code)` trata NULLs como distintos. Para classes sem ticker (CDB, LCI, LCA, OUTRO) é possível duplicar o mesmo ativo sem código.
- Cenário de falha concreto: dois registos iguais de CDB do mesmo emissor entram como ativos distintos, o que distorce a carteira.
- Estado: plausível (depende de a aplicação aceitar código vazio; a unicidade com NULL está confirmada).
- Recomendação: confirmar a regra de negócio; se não houver ativos distintos sem código, usar `NULLS NOT DISTINCT` (PostgreSQL 15+) ou um índice parcial.

### L01-22 — Moedas sem CHECK de maiúsculas fora de postings e de financial_accounts
- Ficheiros: apps/api/prisma/migrations/20260808161500_financial_invariants/migration.sql:33 e :37 (únicos CHECK de maiúsculas); sem CHECK em apps/api/prisma/migrations/20260808161251_init/migration.sql:154-155 (exchange_rates.fromCurrency/toCurrency), :263 (cards.currency), :419 (bills.currency), e apps/api/prisma/migrations/20261121090000_reporting_rates/migration.sql:6-7
- Área: migrations
- Severidade: baixo
- Descrição concreta: o comentário do invariante (linha 30) diz que o CHECK impede "eur" e "Eur" coexistirem, mas só se aplica a `postings.currency` e `financial_accounts.currency`. As restantes colunas CHAR(3) de moeda aceitam minúsculas.
- Cenário de falha concreto: uma taxa ou uma fatura gravada com "eur" não coincide com "EUR" nas junções ou nos agregados por moeda.
- Estado: confirmado.
- Recomendação: acrescentar CHECK `UPPER` nestas colunas numa migration aditiva, após verificar dados existentes.

### L01-23 — Valores e datas sem CHECK de sinal, ordem ou intervalo
- Ficheiros: init:319 (installments.amount), :418 (bills.totalAmount), :390 (contracts.contractedAmount), :539 (budget_lines.plannedAmount), :262 (cards.creditLimit); :343 (recurring_rules.dayOfMonth sem 1-31), :346 (toleranceDays), :344-345 (recurring_rules.startDate/endDate sem endDate >= startDate), :393-394 (contracts.startDate/endDate sem ordem); :299-300 (installment_plans.principalAmount/financedAmount)
- Área: migrations
- Severidade: baixo
- Descrição concreta: há CHECK para posting, cartão (dia 1-31), período de fatura e orçamento, mas não para estas colunas. Alguns valores podem ser negativos por desenho (p.ex. crédito), pelo que o achado é de consistência, não de erro certo.
- Cenário de falha concreto: uma regra recorrente com fim anterior ao início ou um `dayOfMonth` de 45 é gravada e só falha, ou é ignorada em silêncio, na geração de ocorrências.
- Estado: confirmado (ausência verificada nas migrations lidas).
- Recomendação: decidir caso a caso; para os intervalos e datas, acrescentar CHECK numa migration aditiva.

### L01-24 — Identificadores bancários guardados em claro
- Ficheiro: apps/api/prisma/migrations/20260808161251_init/migration.sql:135-139
- Área: migrations
- Severidade: baixo
- Descrição concreta: `iban`, `accountNumber`, `branchCode`, `routingNumber` e `extraIdentifiers` (JSONB) são TEXT/JSONB sem cifra na camada de dados, e o schema não declara cifra em repouso.
- Cenário de falha concreto: um dump da base (backup) expõe IBANs e números de conta reais em claro a quem tiver acesso ao ficheiro de backup.
- Estado: plausível (a proteção pode existir ao nível do volume ou do backup cifrado, o que não foi verificado).
- Recomendação: confirmar se os backups estão cifrados (fora deste lote); se o modelo de ameaça o exigir, avaliar cifra de colunas sensíveis em decisão própria (ADR).

## Ficheiros sem achados
.env.example (exceto L01-11), .github/ISSUE_TEMPLATE/*, .github/PULL_REQUEST_TEMPLATE.md, .husky/pre-commit-integration-tests (exceto L01-07), .prettierignore, .prettierrc.json, migrations 20261105090000, 20261122120000, 20261126110000, 20261126230000, 20261126240000, 20261126260000, 20261126270000 (sem achados confirmados além dos já listados acima).


### Lote 02 — achados do subagente


Raiz dos caminhos: /private/tmp/claude-501/s/502352997080/scratchpad/wt-main (origin/main 8c52a256, só leitura).
Todos os 32 ficheiros da lista foram lidos por inteiro. Verificações cruzadas por grep/ls: enums e tabelas criadas antes da separação por esquema estão todas movidas (sem achado); `documentUrl` validado (IsUrl + isWebLink, sem achado); avatar validado por magic bytes (sem achado); revogação de sessões OAuth por grant existe (oauth.service.ts:370).

### L02-01 — Chave do catálogo pode exceder VARCHAR(200)
- Ficheiro: apps/api/prisma/migrations/20261224120000_game_deals_free_offer_catalog/migration.sql:12 (key VARCHAR(200)), :13 (supplier VARCHAR(50)), :14 (supplierId VARCHAR(200))
- Área: migrations
- Severidade: baixo
- Descrição concreta: a chave é construída como `${supplier}:${supplierId}` (apps/api/src/modules/game-deals/domain/free-offer.ts:62). O comprimento máximo é 50 + 1 + 200 = 251, mas a coluna `key` tem 200.
- Cenário de falha: um supplierId com mais de 149 caracteres (com supplier de 50) faz falhar o INSERT, e com ele o `replaceActiveOffers` inteiro. Com os ids atuais da Epic é improvável.
- Estado: confirmado (aritmética e linhas verificadas; impacto depende dos dados reais).
- Recomendação: alargar `key` para VARCHAR(251) ou validar o comprimento de supplierId no adaptador.

### L02-02 — Classificador aceita oferta ainda não iniciada
- Ficheiro: apps/api/src/modules/game-deals/domain/free-offer.ts:51-53 (só verifica `endsAt`; não há verificação de `startsAt > now`)
- Área: game-deals
- Severidade: médio
- Descrição concreta: `classifySupplierOffer` devolve `status: 'free'` para uma oferta com `startsAt` no futuro e `endsAt` também no futuro. Nenhum teste em free-offer.spec.ts cobre `startsAt` posterior a NOW.
- Cenário de falha: um adaptador que não filtre promoções futuras (o da Epic filtra, em epic-free-games.ts:47) faria entrar no catálogo uma oferta que ainda não está ativa, com notificação indevida. Hoje o risco é de defesa em profundidade, não um defeito visível.
- Estado: plausível (regra ausente no domínio; a proteção atual está só no adaptador).
- Recomendação: acrescentar `startsAt > now` → rejeitar com novo motivo (por exemplo `not-started`) e um teste de regressão.

### L02-03 — Oferta "grátis" sem preço original não é distinguida
- Ficheiro: apps/api/src/modules/game-deals/domain/free-offer.ts:43 (só verifica `finalPriceCents !== 0n`)
- Área: game-deals
- Severidade: baixo
- Descrição concreta: `originalPriceCents` nunca é validado. Um item com preço original 0 e final 0 (jogo gratuito de origem, não promoção) passa como oferta gratuita de tipo `permanent`.
- Cenário de falha: jogos free-to-play aparecem como "oferta" no monitor, gerando ruído.
- Estado: plausível.
- Recomendação: exigir `originalPriceCents > 0n` ou rejeitar com motivo próprio; cobrir com teste.

### L02-04 — Store em memória não respeita o contrato descrito
- Ficheiro: apps/api/src/modules/game-deals/domain/free-offer-store.ts:22-24 (replaceActiveOffers não filtra `offers` pelo `supplier`, não deduplica e não usa `seenAt`)
- Área: game-deals
- Severidade: baixo
- Descrição concreta: a interface (linhas 10-12) diz que apenas as ofertas desse supplier são substituídas e que as de outros suppliers "não são tocadas". A implementação aceita `offers` de qualquer supplier e acrescenta-as, e o parâmetro `seenAt` (linha 22) é ignorado, pelo que `lastSeenAt` nunca é registado nesta implementação.
- Cenário de falha: em testes ou uso local, ofertas de outro supplier entram no conjunto sem serem removidas nem validadas; a implementação em memória diverge do Prisma store (suppliers/free-offer-catalog.prisma-store.ts) que o contrato deve reproduzir.
- Estado: confirmado (linhas verificadas).
- Recomendação: validar `offer.supplier === supplier` (lançar erro ou filtrar), deduplicar por `key` e guardar `seenAt`, ou documentar a limitação.

### L02-05 — README desatualizado: diz "sem persistência"
- Ficheiro: apps/api/src/modules/game-deals/README.md:4
- Área: outra
- Severidade: baixo
- Descrição concreta: o texto diz "Sem persistência", mas a migration 20261224120000 cria `game_deals.free_offer_catalog_entries` e existe `suppliers/free-offer-catalog.prisma-store.ts`.
- Cenário de falha: quem lê o README conclui que não há base de dados para o catálogo.
- Estado: confirmado.
- Recomendação: atualizar o estado atual (AGENTS.md pede que o documento descreva o que é verdade).

### L02-06 — README aponta ficheiros e pastas que não existem
- Ficheiro: apps/api/src/modules/game-deals/README.md:13
- Área: outra
- Severidade: baixo
- Descrição concreta: o README diz "Entrada pública em `index.ts` e manifesto em `manifest.ts`" e "Tarefas em segundo plano em `jobs/`". Em `apps/api/src/modules/game-deals/` existem só `README.md`, `domain/` e `suppliers/`. As tarefas em segundo plano estão em `suppliers/epic/epic-refresh.ts` e `epic-schedule.ts`.
- Cenário de falha: a regra "outras aplicações só importam de index.ts" fica sem ficheiro que a cumpra, e quem procura o agendador não o encontra no sítio indicado.
- Estado: confirmado (ls verificado).
- Recomendação: corrigir o README para a estrutura real ou criar os ficheiros referidos, se a regra estrutural for para manter.

### L02-07 — Asserções fracas e guardas com throw nos testes do classificador
- Ficheiro: apps/api/src/modules/game-deals/domain/free-offer.spec.ts:89 (expressão booleana de três condições com `toBe(true)`); :97 e :108 (`throw new Error` como guarda em vez de `expect`)
- Área: testes
- Severidade: baixo
- Descrição concreta: no teste de chave (linha 89), a expressão `epic.status === 'free' && other.status === 'free' && epic.offer.key !== other.offer.key` colapsa tudo num booleano. Se o estado não for `free`, a falha diz "expected false to be true", sem indicar qual resultado foi devolvido. As linhas 97 e 108 usam `throw` no lugar de `expect`.
- Cenário de falha: diagnóstico difícil quando a classificação muda; não há falso positivo, mas a mensagem de erro é pobre.
- Estado: confirmado.
- Recomendação: `expect(epic).toMatchObject({status:'free'})` antes de comparar as chaves, e `expect(a.status).toBe('free')` nas guardas.

### L02-08 — Título e URL sem limite no domínio, colunas com VARCHAR(300) e VARCHAR(1000)
- Ficheiro: apps/api/prisma/migrations/20261224120000_game_deals_free_offer_catalog/migration.sql:15 (title VARCHAR(300)), :16 (url VARCHAR(1000)); apps/api/src/modules/game-deals/domain/free-offer.ts:65-66 (título e URL copiados sem validação)
- Área: game-deals
- Severidade: médio
- Descrição concreta: o classificador copia `title` e `url` sem limite de comprimento nem validação de formato. A coluna tem limites.
- Cenário de falha: um título com mais de 300 caracteres faz falhar o INSERT, e com ele o `replaceActiveOffers` do supplier inteiro. Todas as ofertas desse supplier deixam de ser atualizadas, e as antigas continuam ativas.
- Estado: plausível (depende do que o adaptador devolver; o domínio não impõe o limite).
- Recomendação: validar ou truncar no domínio (com teste de regressão), e rejeitar URLs que não sejam `https:`.

### L02-09 — Nomes de tabela e coluna em PascalCase no esquema mail
- Ficheiro: apps/api/prisma/migrations/20261224100000_mail_accounts/migration.sql:11 (`"mail"."MailAccount"`), :15-23 (colunas camelCase com "householdId" etc. são coerentes, mas o nome da tabela não)
- Área: migrations
- Severidade: baixo
- Descrição concreta: todas as outras tabelas usam o padrão de nome da migration (tabelas em PascalCase do Prisma são o padrão deste projeto, por exemplo `"contract_price_versions"` em snake_case). A tabela `MailAccount` e as enums `MailProvider` e `MailAccountStatus` usam PascalCase, e as restantes tabelas do esquema `game_deals` e `price_tracking` usam snake_case.
- Cenário de falha: inconsistência que obriga a lembrar exceções ao escrever SQL manual e nas consultas diretas.
- Estado: confirmado.
- Recomendação: decidir uma convenção e documentá-la; não alterar migrations já aplicadas (a mudança seria só para migrations futuras).

### L02-10 — FK de holderPersonId sem índice
- Ficheiro: apps/api/prisma/migrations/20261224100000_mail_accounts/migration.sql:35 (FK `MailAccount_holderPersonId_fkey`), :29 (só índice em householdId)
- Área: migrations
- Severidade: baixo
- Descrição concreta: `holderPersonId` tem FK com `ON DELETE RESTRICT` e não tem índice.
- Cenário de falha: apagar ou consultar uma pessoa faz pesquisa sequencial na tabela de contas de correio.
- Estado: confirmado.
- Recomendação: `CREATE INDEX ... ON "mail"."MailAccount"("holderPersonId")` numa migration nova.

### L02-11 — FKs de transfer_pairs sem índice
- Ficheiro: apps/api/prisma/migrations/20261222171222_transfer_pairs/migration.sql:4-5 (colunas debitTransactionId e creditTransactionId sem índice); :20 e :23 (índices só em householdId e transferTransactionId); :28-32 (FKs)
- Área: migrations
- Severidade: médio
- Descrição concreta: `debitTransactionId` e `creditTransactionId` são FKs (`ON DELETE NO ACTION`) sem índice. O serviço de emparelhamento procura pares por estas colunas (transfer-pairing.service.ts:421, :467).
- Cenário de falha: a verificação de FK ao apagar um lançamento e as consultas de emparelhamento fazem varredura completa de `transfer_pairs`, cada vez mais lenta com o histórico.
- Estado: confirmado (ausência de índice verificada nas linhas indicadas).
- Recomendação: criar índices em `debitTransactionId` e `creditTransactionId` numa migration nova.

### L02-12 — Nada impede que o mesmo lançamento entre em dois pares ativos
- Ficheiro: apps/api/prisma/migrations/20261222171222_transfer_pairs/migration.sql:5-7 (sem UNIQUE em debitTransactionId, creditTransactionId, transferTransactionId); :14-15 (reversedAt, reversalReason)
- Área: migrations
- Severidade: médio
- Descrição concreta: não há restrição única sobre as colunas de lançamento, nem índice único parcial para pares não revertidos (`WHERE "reversedAt" IS NULL`). A integridade depende só do código de aplicação.
- Cenário de falha: uma corrida entre dois pedidos de emparelhamento cria dois pares que reutilizam o mesmo débito, e o saldo fica contado em duplicado nos relatórios.
- Estado: plausível (depende da lógica do serviço, que não foi lida nesta lista).
- Recomendação: índice único parcial `(debitTransactionId) WHERE "reversedAt" IS NULL` e o mesmo para crédito, com teste de regressão.

### L02-13 — Tabelas OAuth sem FK para utilizador, household e grant
- Ficheiro: apps/api/prisma/migrations/20261223210000_oauth_remote_mcp/migration.sql:19-21 (oauth_codes: clientId, userId, householdId sem FK); :25 (grantId sem FK nem índice); :36-38 (oauth_grants: clientId, userId, householdId sem FK); :79 (única FK, oauth_refresh_tokens.grantId)
- Área: isolamento
- Severidade: médio
- Descrição concreta: `oauth_codes.userId`, `householdId` e `oauth_grants.userId`, `householdId` não têm FK para `core.users` e `core.households`. Apagar um household ou um utilizador não remove os grants nem os códigos associados.
- Cenário de falha: um grant de um household apagado continua válido para o refresh token, e se o código de autorização ou o token confiar no `householdId` guardado sem reconfirmar a pertença, pode dar acesso a um household que já não existe ou a um household recriado com o mesmo id. O risco concreto depende de oauth.service.ts validar a pertença no uso; não foi verificado aqui.
- Estado: confirmado (ausência de FK nas linhas indicadas); impacto plausível.
- Recomendação: FKs para `core.users`, `core.households` e `oauth_clients.clientId` com `ON DELETE CASCADE`, e índice em `oauth_codes.grantId`.

### L02-14 — redirectUris pode ser NULL
- Ficheiro: apps/api/prisma/migrations/20261223210000_oauth_remote_mcp/migration.sql:9
- Área: migrations
- Severidade: baixo
- Descrição concreta: `"redirectUris" TEXT[]` não tem `NOT NULL`. Um cliente pode ser criado sem lista de URIs de redirecionamento.
- Cenário de falha: se a validação de `redirect_uri` for `includes(...)` sobre um valor nulo, ocorre erro em vez de rejeição limpa. Sem o código não se confirma o efeito.
- Estado: confirmado (coluna nullable); impacto plausível.
- Recomendação: `NOT NULL DEFAULT '{}'` numa migration nova, ou CHECK `cardinality("redirectUris") > 0`.

### L02-15 — sessions.oauthGrantId sem FK
- Ficheiro: apps/api/prisma/migrations/20261223210000_oauth_remote_mcp/migration.sql:2 (coluna), :76 (só índice)
- Área: migrations
- Severidade: baixo
- Descrição concreta: `sessions.oauthGrantId` tem índice mas não tem FK para `oauth_grants`. A revogação em cascata está feita no código (oauth.service.ts:370), não na base de dados.
- Cenário de falha: um código que revogue grants sem passar por essa função deixa sessões ativas. A revogação atual cobre o caminho principal.
- Estado: plausível.
- Recomendação: FK com `ON DELETE SET NULL` ou documentar que a revogação é só em código.

### L02-16 — Sessão de leitura por API sem FK, índice nem CHECK de coerência
- Ficheiro: apps/api/prisma/migrations/20261213100000_api_readonly_sessions/migration.sql:2-3
- Área: isolamento
- Severidade: médio
- Descrição concreta: `apiHouseholdId UUID` não tem FK para `households`, não tem índice e não há CHECK que exija `apiHouseholdId IS NOT NULL` quando `apiReadOnly = true`. É a coluna que delimita o household de uma credencial de IA.
- Cenário de falha: uma sessão `apiReadOnly = true` com `apiHouseholdId` NULL ou apontando para um household apagado depende inteiramente do código para não expor dados. Uma verificação esquecida num ponto de leitura dá acesso a outro household ou a todos.
- Estado: plausível (o uso no código de leitura não foi verificado nesta lista).
- Recomendação: CHECK `NOT ("apiReadOnly") OR "apiHouseholdId" IS NOT NULL`, FK para `core.households`, e teste negativo de isolamento se ainda não existir.

### L02-17 — Estado e origem da inbox sem CHECK
- Ficheiro: apps/api/prisma/migrations/20261217100000_document_inbox/migration.sql:8 (status VARCHAR(16) DEFAULT 'PENDING'), :9 (source VARCHAR(16))
- Área: migrations
- Severidade: baixo
- Descrição concreta: `status` e `source` são VARCHAR sem enum nem CHECK, ao contrário de outras colunas de estado do projeto que usam enums.
- Cenário de falha: um valor de estado escrito por outro caminho de código (ou manualmente) passa sem erro e a inbox deixa de filtrar corretamente.
- Estado: confirmado.
- Recomendação: enum ou CHECK numa migration nova.

### L02-18 — createdByUserId sem FK
- Ficheiro: apps/api/prisma/migrations/20261217100000_document_inbox/migration.sql:23
- Área: migrations
- Severidade: baixo
- Descrição concreta: `createdByUserId UUID NOT NULL` não tem FK para `core.users` (só o household tem FK, linha 33).
- Cenário de falha: a eliminação de um utilizador deixa itens da inbox com autor inexistente.
- Estado: confirmado.
- Recomendação: FK para `core.users` com a política de eliminação decidida.

### L02-19 — Valor e moeda originais sem CHECK de coerência
- Ficheiro: apps/api/prisma/migrations/20261219120000_card_purchase_original_amount/migration.sql:4-5
- Área: migrations
- Severidade: baixo
- Descrição concreta: `originalAmount` e `originalCurrency` podem ficar uma nula e a outra preenchida, ou com valor não positivo. Não há CHECK, e `CHAR(3)` aceita qualquer código de três caracteres.
- Cenário de falha: um lançamento com moeda original sem montante leva a conversões erradas em relatórios.
- Estado: plausível.
- Recomendação: CHECK `("originalAmount" IS NULL) = ("originalCurrency" IS NULL)` e `"originalAmount" > 0`.

### L02-20 — Preços de versões de contrato sem CHECK de sinal; createdById sem FK
- Ficheiro: apps/api/prisma/migrations/20261126280000_contract_price_versions/migration.sql:8-11 (contractedAmount, discountAmount, toleranceAmount sem CHECK >= 0); :13 (createdById sem FK)
- Área: migrations
- Severidade: baixo
- Descrição concreta: os montantes de preço e tolerância aceitam negativos sem restrição na base de dados; `createdById` não tem FK para `core.users`.
- Cenário de falha: um montante negativo ou uma tolerância negativa entram por caminho direto (SQL ou outro serviço) e alteram cálculos de divergência.
- Estado: plausível.
- Recomendação: CHECK `>= 0` nos montantes e FK em `createdById`.

### L02-21 — Ligação de carregamento de cartão alimentação: FK e CHECK em falta
- Ficheiro: apps/api/prisma/migrations/20261222100000_benefit_top_up_links/migration.sql:13 (matchKind VARCHAR(40) sem CHECK), :15 (decidedBy UUID sem FK)
- Área: migrations
- Severidade: baixo
- Descrição concreta: `decidedBy` é um UUID de utilizador sem FK; `matchKind` é texto livre sem enum nem CHECK.
- Cenário de falha: a auditoria de quem confirmou ou rejeitou um carregamento pode apontar para um utilizador inexistente.
- Estado: confirmado.
- Recomendação: FK para `core.users` e enum/CHECK para `matchKind`.

### L02-22 — Contadores de confirmação de importação sem CHECK
- Ficheiro: apps/api/prisma/migrations/20261222200000_import_confirmation_state/migration.sql:5 (confirmationDone INTEGER DEFAULT 0), :10 (confirmationTotal INTEGER DEFAULT 0)
- Área: migrations
- Severidade: baixo
- Descrição concreta: não há CHECK de `confirmationDone >= 0` nem `confirmationDone <= confirmationTotal`.
- Cenário de falha: um progresso acima de 100% ou negativo aparece na interface de importação se o código de atualização falhar a meio.
- Estado: plausível.
- Recomendação: CHECK nas duas colunas.

### L02-23 — Idioma da instância sem lista fechada
- Ficheiro: apps/api/prisma/migrations/20261221120000_instance_language/migration.sql:5
- Área: migrations
- Severidade: baixo
- Descrição concreta: `language VARCHAR(10) NOT NULL DEFAULT 'pt-PT'` aceita qualquer texto de até 10 caracteres, sem CHECK com os idiomas suportados pelo catálogo.
- Cenário de falha: um valor inválido escrito por outro caminho faz falhar a resolução de textos na interface.
- Estado: plausível.
- Recomendação: CHECK com a lista de idiomas com catálogo completo.

### L02-24 — Tabela de falhas de credenciais sem retenção
- Ficheiro: apps/api/prisma/migrations/20261126300000_credential_failures/migration.sql:2-9
- Área: outra
- Severidade: baixo
- Descrição concreta: a tabela cresce sem limite de tempo e não há índice ou política de limpeza definida na migration. É usada para limitar tentativas (ADR-0025).
- Cenário de falha: crescimento contínuo de uma tabela de segurança, e consultas de limite cada vez mais lentas se a pesquisa não for limitada por `failedAt`.
- Estado: plausível.
- Recomendação: job de limpeza de registos antigos com teste, ou documentar a retenção.

### L02-25 — Backfill de ligações de extratos depende de texto livre
- Ficheiro: apps/api/prisma/migrations/20261126290000_imported_record_links/migration.sql:31 (`position(o."id"::text IN t."notes") > 0`), :32 (`t."notes" LIKE 'Emparelhadas como transferência (%'`)
- Área: migrations
- Severidade: baixo
- Descrição concreta: o backfill identifica os lançamentos originais pelo id escrito nas notas. Um lançamento cujas notas foram editadas antes desta migration fica sem ligação. `ON CONFLICT DO NOTHING` (linha 33) descarta em silêncio os conflitos.
- Cenário de falha: linhas importadas de pares antigos perdem a ligação e voltam a aparecer como não conciliadas. Não há reescrita de registo contabilizado; a migration só acrescenta linhas.
- Estado: plausível (migration já aplicada; a correção seria só informativa).
- Recomendação: não alterar a migration aplicada; registar a limitação e, se necessário, um script de verificação separado.

### L02-26 — FK de alerts.itemId sem índice
- Ficheiro: apps/api/prisma/migrations/20261224120000_price_tracking_init/migration.sql:49-60 (tabela alerts sem índice em itemId), :75 (índice só em householdId, readAt), :90 (FK alerts_itemId_fkey)
- Área: migrations
- Severidade: baixo
- Descrição concreta: a FK `alerts.itemId` com `ON DELETE CASCADE` não tem índice. O `observations.itemId` tem índice (linha 69), o `alerts.itemId` não.
- Cenário de falha: apagar um item faz varredura completa de `alerts` para cascata.
- Estado: confirmado.
- Recomendação: `CREATE INDEX ... ON "price_tracking"."alerts"("itemId")`.

### L02-27 — Dinheiro em DECIMAL no price-tracking e moeda sem CHECK, em contraste com o domínio em cêntimos
- Ficheiro: apps/api/prisma/migrations/20261224120000_price_tracking_init/migration.sql:21-22 (currency CHAR(3), lastPrice DECIMAL(20,6)), :40-41 (observations.price, currency), :54-55 (alerts.price, currency)
- Área: price-tracking
- Severidade: baixo
- Descrição concreta: o price-tracking guarda preços em `DECIMAL(20,6)` e moedas em `CHAR(3)` sem CHECK. O domínio game-deals usa `bigint` em cêntimos (free-offer.ts:18-19). São duas convenções para o mesmo tipo de dado no mesmo repositório. `DECIMAL` não é float, por isso não viola a regra, mas a convenção não é única.
- Cenário de falha: comparações de preço entre os dois módulos com escalas diferentes; moeda inválida aceite pela base de dados.
- Estado: plausível.
- Recomendação: decidir uma convenção monetária (ver ADR de dinheiro, se existir) e acrescentar CHECK no formato da moeda.


### Lote 03 — achados do subagente


Raiz lida: /private/tmp/claude-501/s/502352997080/scratchpad/wt-main
Os 32 ficheiros da lista foram lidos integralmente com Read. Nenhum teste foi corrido.

### L03-01 — Corpo da resposta sem timeout (o timer é limpo antes da leitura)
- Ficheiro: apps/api/src/modules/price-tracking/extraction/fetcher.ts:68
- Área: segurança
- Severidade: alto
- Descrição concreta: o `setTimeout` que aborta o pedido é limpo no `finally` (linha 76) assim que `transport` devolve a resposta. A leitura do corpo (`readLimited`, linha 92) corre depois, sem timer nem abort. Só o limite de tamanho (2 MiB) existe.
- Cenário de falha concreto: um servidor responde 200 e envia o corpo gota a gota (ou não fecha o stream). `readLimited` fica pendurado indefinidamente, bloqueando o pedido de `addItem`/`refreshItem` e, num worker, a fila de verificações.
- Estado: confirmado (linhas 68, 76 e 92 verificadas)
- Recomendação: manter o timeout ativo até ao fim da leitura do corpo (limpar o timer só depois de `readLimited`), ou aplicar um deadline total ao `safeFetch`. Adicionar teste com stream que nunca termina.

### L03-02 — Validação DNS não está ligada ao pedido real (rebinding / TOCTOU)
- Ficheiro: apps/api/src/modules/price-tracking/extraction/fetcher.ts:61
- Área: segurança
- Severidade: alto
- Descrição concreta: o hostname é resolvido e os endereços são verificados (linhas 61-65), mas `deps.transport(check.url, ...)` (linha 71) recebe apenas o URL. O runtime (fetch) volta a resolver o DNS quando faz o pedido. Um nome que responde com IP público na verificação e privado no pedido passa a barreira.
- Cenário de falha concreto: um domínio controlado por um atacante alterna o registo A entre um IP público (verificação) e 169.254.169.254 ou 127.0.0.1 (pedido real). O servidor pedido ao ERP acede a um endereço interno.
- Estado: confirmado na forma do código (linhas 61, 65 e 71); a exploração depende do comportamento de DNS e é plausível.
- Recomendação: fazer o pedido diretamente ao IP validado (com cabeçalho Host e SNI/TLS corretos), ou usar um agente/lookup que rejeite endereços privados no momento da ligação.

### L03-03 — Regras de robots.txt com wildcard são ignoradas, contrário ao comentário
- Ficheiro: apps/api/src/modules/price-tracking/extraction/robots.ts:34
- Área: price-tracking
- Severidade: médio
- Descrição concreta: o comentário diz que um caminho com wildcard é tratado como prefixo "que é a leitura mais restritiva". Na prática, `Disallow: /*?sort=` ou `Disallow: /*/carrinho` passa a ser o prefixo literal `/*?sort=`, que quase nunca corresponde (linha 48, `path.startsWith(rule.path)`). A regra é, por isso, ignorada, o que é mais permissivo, não mais restritivo.
- Cenário de falha concreto: a loja proíbe `/*/checkout` no robots.txt; o ERP considera a página permitida e faz pedidos a ela, violando ADR-0053 e o próprio robots.txt.
- Estado: confirmado (comentário nas linhas 34-35, lógica na linha 48). O spec de robots não testa wildcards (robots.spec.ts inteiro).
- Recomendação: implementar `*` e `$` (ou, no mínimo, tratar uma regra com wildcard como correspondência por expressão regular). Corrigir o comentário. Adicionar testes com wildcard.

### L03-04 — robots.txt com desafio Cloudflare (403) é tratado como "sem ficheiro" e abre a porta
- Ficheiro: apps/api/src/modules/price-tracking/extraction/fetcher.ts:139
- Área: segurança
- Severidade: médio
- Descrição concreta: a condição trata qualquer 4xx exceto 429 como "robots.txt inexistente, tudo permitido". Um 403 com `cf-mitigated: challenge` (que `safeFetch` reporta como `challenge`, linha 86) cai nesta condição porque `result.status` é 403. O cabeçalho de desafio não é considerado aqui.
- Cenário de falha concreto: a loja põe um desafio à frente de `/robots.txt`. O ERP grava `allowed` durante 24 h e tenta a página de produto. Na prática o pedido seguinte também recebe desafio, mas a intenção da regra ("um servidor a falhar nunca é porta aberta") fica contrariada.
- Estado: confirmado na condição (linha 139). O efeito prático é plausível, porque a página também é bloqueada.
- Recomendação: tratar `reason === 'challenge'` e `'blocked'` como `robots-unavailable` (ou sem cache permissivo), independentemente do estado HTTP. Adicionar teste com robots.txt 403 + `cf-mitigated`.

### L03-05 — URL da imagem extraída da página não é validada nem resolvida
- Ficheiro: apps/api/src/modules/price-tracking/extraction/structured-data.ts:63
- Área: segurança
- Severidade: médio
- Descrição concreta: `imageFrom` devolve a string tal como vem do JSON-LD ou da meta tag (linhas 65 e 67), sem exigir `http(s)`, sem rejeitar `data:`/`javascript:`, sem resolver URLs relativos. O valor é depois gravado em `imageUrl` (service.ts:81 e 156) e, mais tarde, vai à interface.
- Cenário de falha concreto: uma página maliciosa (ou um ataque a um texto da loja) define `image` como `data:` gigante ou como URL de rastreio de terceiros; a interface carrega-o no browser do utilizador. Um URL relativo fica ambíguo. Isto é URL vinda de fora sem validação.
- Estado: confirmado (linhas 63-67 e 96).
- Recomendação: passar o URL por `validateTargetUrl` (ou regra equivalente) depois de o resolver contra o URL da página; descartar o resto (`imageUrl: null`). Adicionar teste com `data:` e com URL relativo.

### L03-06 — Preço ambíguo (`1.234` ou `1,234`) é aceite como decimal
- Ficheiro: apps/api/src/modules/price-tracking/extraction/price.ts:8
- Área: price-tracking
- Severidade: médio
- Descrição concreta: o comentário da linha 5 diz "Anything ambiguous is rejected, never guessed". Mas `PLAIN` (linha 8) aceita um separador único seguido de 1 ou mais dígitos, e a linha 32 converte para decimal. Assim `1.234` vira 1,234 e `1,500` vira 1,5. Estes valores são ambíguos entre milhares e decimais.
- Cenário de falha concreto: uma página com formato americano mostra `1,299` (1299 EUR). O ERP guarda `1.299` e dispara um alerta de preço-alvo falso (ou nunca dispara quando devia). Erro de ordem de grandeza.
- Estado: confirmado (regex na linha 8, conversão nas linhas 31-32). Os testes de price.spec.ts não cobrem estes casos.
- Recomendação: rejeitar um separador único seguido de exatamente três dígitos (ou tratá-lo como ambíguo), ou exigir casa decimal de 1-2 dígitos. Adicionar testes para `1.234`, `1,234` e `1,50`.

### L03-07 — normalizePrice aceita `number` e converte via `String`, com risco de artefactos binários
- Ficheiro: apps/api/src/modules/price-tracking/extraction/price.ts:16
- Área: price-tracking
- Severidade: baixo
- Descrição concreta: a assinatura aceita `number` (linha 14) e o caminho numérico usa `String(raw)` (linha 18). Um valor binário como `0.1 + 0.2` vira `'0.30000000000000004'`, que é aceite. As regras do projeto proíbem `number` em cálculo monetário; aqui é só conversão de entrada, mas o caminho chega a ser usado (structured-data.ts:97 passa JSON `number`).
- Cenário de falha concreto: JSON-LD com `"price": 19.999999999999996` (ou resultado de um cálculo no site) é guardado com muitas casas decimais.
- Estado: confirmado (linhas 14-18).
- Recomendação: aceitar apenas `string` em `normalizePrice`; o chamador converte o JSON `number` com a sua representação textual original, ou rejeita números. Remover `number` da assinatura.

### L03-08 — Moeda de uma fonte e preço de outra fonte são combinados
- Ficheiro: apps/api/src/modules/price-tracking/extraction/structured-data.ts:124
- Área: price-tracking
- Severidade: médio
- Descrição concreta: `merged` escolhe cada campo separadamente: `price: ld?.price ?? meta.price` (linha 126) e `currency: ld?.currency ?? meta.currency` (linha 127). Se o JSON-LD tem moeda válida mas preço inválido (`"price": "consultar"`, devolve `price: null` mas `currency: 'EUR'`), o preço vem da meta tag e fica com a moeda do JSON-LD. Se a meta tag estiver noutra moeda, o preço fica mal rotulado.
- Cenário de falha concreto: página com JSON-LD `{price: "consultar", priceCurrency: "EUR"}` e meta `product:price:amount=59` `product:price:currency=USD`: o resultado é `59 EUR`.
- Estado: plausível (a combinação depende de existir meta tag de moeda diferente; a lógica de merge confirma-se nas linhas 123-128). Não há teste de fontes mistas em structured-data.spec.ts.
- Recomendação: escolher uma fonte para o par (preço, moeda) e nunca misturar; só usar meta se a fonte primária não tiver preço. Adicionar teste com fontes mistas.

### L03-09 — Atualizações concorrentes do mesmo item podem alertar duas vezes
- Ficheiro: apps/api/src/modules/price-tracking/application/price-tracking.service.ts:107
- Área: price-tracking
- Severidade: médio
- Descrição concreta: `refreshItem` lê o item (linha 108), faz pedidos externos (linhas 117-124), decide o alerta com o `lastPrice` lido (linhas 126-133), e só depois grava (linhas 135-162). Não há bloqueio nem verificação de versão. Duas execuções simultâneas (refresh manual e agendado, ou duplo clique) leem o mesmo `lastPrice`, ambas decidem `alert: true` e ambas inserem um alerta.
- Cenário de falha concreto: o utilizador clica em "atualizar" enquanto o worker corre; dois alertas "TARGET_REACHED" para o mesmo preço.
- Estado: plausível (não há código de concorrência no lote; a sequência ler-decidir-gravar confirma-se).
- Recomendação: gravar com condição (`lastPrice`/`lastCheckedAt` esperados) ou um bloqueio por item; ou deduplicar alertas por (item, preço, dia). Adicionar teste de duas chamadas concorrentes.

### L03-10 — Catálogo Epic desativado por uma resposta válida mas vazia
- Ficheiro: apps/api/src/modules/game-deals/suppliers/epic/epic-refresh.ts:44
- Área: game-deals
- Severidade: médio
- Descrição concreta: o comentário (linhas 20-22) diz que uma falha temporária não pode parecer "nenhum jogo grátis". Mas uma resposta bem formada com `elements: []` (ou com todos os elementos filtrados por `toSupplierOffer`) é "sucesso" e chama `replaceActiveOffers` com lista vazia, desativando todas as ofertas Epic (linhas 43-56 do spec testam exatamente este comportamento).
- Cenário de falha concreto: a Epic devolve catálogo vazio durante uma degradação, ou uma mudança de esquema que faz `toSupplierOffer` rejeitar todos os elementos. Todas as ofertas desaparecem da interface até ao próximo refresh bem-sucedido.
- Estado: plausível (o comportamento é o que o spec espera; a questão é se "vazio" deve ser tratado como suspeito).
- Recomendação: tratar lista vazia (ou queda abrupta face ao número anterior) como `invalid-payload` ou exigir confirmação em execução seguinte. Se for decisão deliberada, documentar no comentário.

### L03-11 — Preço gravado sem moeda fica sem motivo de falha e sem observação
- Ficheiro: apps/api/src/modules/price-tracking/application/price-tracking.service.ts:88
- Área: price-tracking
- Severidade: baixo
- Descrição concreta: `lastFailureReason` fica `null` quando `data.price` existe (linha 88), mesmo que `data.currency` seja `null`. Nesse caso `lastPrice` é gravado (linha 83), mas não há observação (linha 92) nem motivo de falha. O item parece saudável com um preço sem moeda.
- Cenário de falha concreto: página com `price` e sem `priceCurrency`: o item aparece com `lastPrice` e sem histórico, sem indicação de problema.
- Estado: confirmado (linhas 83, 88 e 92).
- Recomendação: tratar "preço sem moeda" como `price-not-found` (ou motivo próprio) e não gravar `lastPrice` nesse caso.

### L03-12 — Criação do item e primeira observação não são atómicas
- Ficheiro: apps/api/src/modules/price-tracking/application/price-tracking.service.ts:91
- Área: price-tracking
- Severidade: baixo
- Descrição concreta: `insertItem` (linha 91) e `insertObservation` (linha 93) são duas escritas sem transação. Se a segunda falhar, fica um item sem histórico; com a deduplicação por URL (linha 62), a repetição devolve `existing` e o histórico nunca é criado.
- Cenário de falha concreto: falha de base de dados entre as duas linhas. O utilizador vê o item sem observação e não há forma de a gerar sem apagar o item.
- Estado: plausível (a ausência de transação confirma-se; a probabilidade de falha é baixa).
- Recomendação: escrever item e observação na mesma transação na implementação Prisma, ou tratar a observação em falta como estado a reparar.

### L03-13 — Nome de teste não corresponde ao que é asserido
- Ficheiro: apps/api/src/modules/price-tracking/application/price-tracking.service.spec.ts:85
- Área: testes
- Severidade: baixo
- Descrição concreta: o teste "stores the item without a price when the page has no price, and says why" afirma `rejected` com `no-product-data` (linha 87) e não verifica que nada foi gravado. O nome promete um item guardado sem preço.
- Cenário de falha concreto: quem lê o teste conclui que existe um comportamento de "item sem preço", que o código não tem; o comportamento real (rejeição) pode ser alterado sem que o teste detete.
- Estado: confirmado (linhas 85-87).
- Recomendação: renomear para "rejects a page without product data and stores nothing", e asserir `repo.items.size === 0`.

### L03-14 — Falta teste de isolamento para `addItem` com a mesma URL em outro household
- Ficheiro: apps/api/src/modules/price-tracking/application/price-tracking.service.spec.ts:61
- Área: testes
- Severidade: médio
- Descrição concreta: `addItem` procura duplicados com `findItemBySourceUrl(householdId, ...)` (service.ts:62). O teste de deduplicação (linhas 61-68) só usa HOUSE_A. Não há teste de que HOUSE_B, ao adicionar a mesma URL, cria um item próprio e não recebe `existing` com o item de HOUSE_A. O teste de isolamento (linhas 123-132) cobre só `refreshItem`/`setTarget`.
- Cenário de falha concreto: um erro no filtro de `findItemBySourceUrl` (ou em implementações Prisma) devolve o item de outro household; o teste não falha.
- Estado: confirmado (ausência de caso no ficheiro). As regras exigem teste negativo de isolamento em código que lê dados privados.
- Recomendação: acrescentar teste: HOUSE_A adiciona PAGE, HOUSE_B adiciona PAGE, e o resultado de B é `created` com `householdId` de B.

### L03-15 — `updateItem` aceita um patch que pode alterar `householdId` ou `id`
- Ficheiro: apps/api/src/modules/price-tracking/application/ports.ts:48
- Área: outra (isolamento)
- Severidade: baixo
- Descrição concreta: a porta declara `updateItem(householdId, itemId, patch: Partial<TrackedItem>)`. O tipo permite `householdId` e `id` no patch. A implementação de referência faz `{ ...item, ...patch }` (in-memory-repository.ts:30), o que mudaria o dono do registo. A documentação (ports.ts:40-42) diz que o household é filtro obrigatório, mas o tipo não impede a alteração.
- Cenário de falha concreto: um futuro chamador passa um patch com `householdId` de outro household; o item muda de dono sem erro.
- Estado: plausível (o serviço atual não passa estes campos; a superfície do tipo confirma-se).
- Recomendação: tipar o patch sem `id` e `householdId` (`Omit<Partial<TrackedItem>, 'id' | 'householdId'>`) e remover esses campos explicitamente na implementação.

### L03-16 — Testes de fetcher não cobrem timeout de corpo nem desafio em robots.txt
- Ficheiro: apps/api/src/modules/price-tracking/extraction/fetcher.spec.ts:37
- Área: testes
- Severidade: baixo
- Descrição concreta: o ficheiro testa redirecionamentos, tamanho, 429, desafio em página, 403 e erro de transporte. Não há teste de timeout (nem do pedido nem da leitura do corpo; ver L03-01), nem de robots.txt com 403 + `cf-mitigated` (ver L03-04). O teste de erro de transporte (linhas 97-103) usa `vi.fn` que rejeita de imediato, não um pedido que excede o `timeoutMs`.
- Cenário de falha concreto: a regressão em L03-01 passa todos os testes.
- Estado: confirmado (ausência de casos no ficheiro).
- Recomendação: acrescentar testes com `timeoutMs` pequeno e transporte que só resolve após o `abort`, e com stream de corpo que não termina.

### L03-17 — Testes de safe-url não cobrem formas IPv6 canónicas nem nomes com ponto final
- Ficheiro: apps/api/src/modules/price-tracking/extraction/safe-url.ts:37
- Área: segurança
- Severidade: baixo
- Descrição concreta: `isPrivateAddress` reconhece `::1` (linha 37) mas não `0:0:0:0:0:0:0:1`; o cálculo de `first` (linha 38) dá 0 para `::127.0.0.1`, `::7f00:1` e para formas NAT64 `64:ff9b::a00:1` (que pode mapear para IPv4 privado), tratadas como públicas. Em `validateTargetUrl`, o host `localhost.` (ponto final) não termina em `.local`/`.internal` (linha 63) e passa. O `fetcher` mitiga a maioria (DNS e `isPrivateAddress` nos endereços resolvidos), por isso o risco é de defesa em profundidade.
- Cenário de falha concreto: um resolver que devolva `0:0:0:0:0:0:0:1` ou um URL com `localhost.` chega ao pedido se a verificação DNS for contornada (ver L03-02).
- Estado: plausível (a lógica confirma-se nas linhas 37-38 e 63; não há teste para estas formas).
- Recomendação: normalizar IPv6 com expansão completa antes de comparar; tratar `localhost.` e `*.localhost` como privados; acrescentar testes.

### L03-18 — Correspondência de agente em robots.txt por substring
- Ficheiro: apps/api/src/modules/price-tracking/extraction/robots.ts:41
- Área: price-tracking
- Severidade: baixo
- Descrição concreta: `ua.includes(a)` aplica o grupo de qualquer `User-agent` que seja substring do nosso token. Com `User-agent: Price` (ou `home`), o grupo desse agente é aplicado ao ERP, o que pode bloquear ou permitir indevidamente.
- Cenário de falha concreto: uma loja tem `User-agent: Price` com `Disallow: /` e `User-agent: *` sem restrições; o ERP fica bloqueado por um grupo que não lhe foi destinado.
- Estado: plausível (a substring confirma-se na linha 41; comportamento de crawlers reais é mais estrito, por isso o impacto é baixo).
- Recomendação: comparar token completo (igualdade case-insensitive, ou prefixo do nome do produto conforme RFC 9309).

### L03-19 — `schedule` não trata função `refresh` que lança de forma síncrona
- Ficheiro: apps/api/src/modules/game-deals/suppliers/epic/epic-schedule.ts:43
- Área: game-deals
- Severidade: baixo
- Descrição concreta: o comentário (linha 42) diz que um throw inesperado não termina o agendamento. `deps.refresh().then(...)` só protege rejeições. Se `refresh` lançar de forma síncrona (o tipo diz Promise, mas o contrato não é verificado), a exceção sai de `tick` e o `scheduleNext` não corre. Como `tick` também é chamado pelo timer (linha 36), a exceção sai do callback do timer.
- Cenário de falha concreto: uma dependência injetada com função normal que lança antes de criar a Promise deixa o refresh parado sem aviso.
- Estado: plausível (o `createEpicRefresher` atual é `async`, logo não lança de forma síncrona; o risco depende de futuros chamadores).
- Recomendação: envolver a chamada num `try` ou usar `Promise.resolve().then(() => deps.refresh())`. O teste de linhas 83-100 só cobre rejeição.

### L03-20 — Teste de libertação do lock não exerce o caminho de exceção
- Ficheiro: apps/api/src/modules/game-deals/suppliers/epic/epic-refresh.spec.ts:121
- Área: testes
- Severidade: baixo
- Descrição concreta: "releases the lock even when the run fails" usa um fetcher que devolve `unavailable` (linhas 123-128), que é um retorno normal. O caminho em que `replaceActiveOffers` lança e o `finally` (epic-refresh.ts:46-48) tem de libertar o lock não é testado. Não há teste em que o store lança.
- Cenário de falha concreto: alguém remove o `finally` ou troca para um `catch` que engole o erro; o teste continua a passar.
- Estado: confirmado (linhas 121-129 e ausência de store que lança).
- Recomendação: acrescentar teste com um `FreeOfferStore` cujo `replaceActiveOffers` rejeita, esperando que a segunda execução não seja `skipped`.

### L03-21 — Conversões repetidas com `as` em volta de `Number.isInteger`
- Ficheiro: apps/api/src/modules/game-deals/suppliers/epic/epic-free-games.ts:77
- Área: game-deals
- Severidade: baixo
- Descrição concreta: `Number.isInteger(original)` (linha 66) já estreita o tipo, mas `BigInt(original as number)` (linha 77) e `BigInt(final as number)` (linha 78) repetem o `as`. O `as` esconde a verdade do tipo (`original` é `unknown`) e pode ocultar uma alteração futura da guarda.
- Cenário de falha concreto: se a guarda for trocada por outra que não estreite (ex.: `typeof original === 'number'`), `BigInt` recebe um `number` não inteiro e lança sem aviso no ponto de uso.
- Estado: confirmado (linhas 66-78).
- Recomendação: guardar com um predicado tipado (`isInteger(value): value is number`) e remover os `as`.

### L03-22 — Escolha de `entitlement` e `requiresSubscription` fixa sem dados que a sustentem
- Ficheiro: apps/api/src/modules/game-deals/suppliers/epic/epic-free-games.ts:84
- Área: game-deals
- Severidade: baixo
- Descrição concreta: `entitlement: 'permanent'` e `requiresSubscription: false` são constantes (linhas 84-85). O comentário (linhas 82-83) admite que trials e acessos temporários não são distinguidos. O domínio classifica com estes valores (`classifySupplierOffer`), por isso uma oferta temporária ou de subscrição fica marcada como permanente grátis.
- Cenário de falha concreto: um jogo com acesso limitado aparece como "grátis para sempre" na interface.
- Estado: confirmado (linhas 84-85 e comentário); o impacto depende de o payload trazer esses campos, o que não está verificado nesta lista.
- Recomendação: derivar a classificação do payload quando existir, ou marcar como `unknown` até haver evidência. Manter o comentário como dívida registada.

### L03-23 — Upserts linha a linha dentro de transação
- Ficheiro: apps/api/src/modules/game-deals/suppliers/free-offer-catalog.prisma-store.ts:71
- Área: game-deals
- Severidade: baixo
- Descrição concreta: `replaceActiveOffers` faz um `upsert` por oferta dentro da transação (linhas 71-75). Para um catálogo grande, são muitas idas à base de dados com a transação aberta, o que aumenta o tempo de bloqueio das linhas e o risco de timeout de transação.
- Cenário de falha concreto: catálogo com muitas centenas de ofertas excede o timeout padrão de transação do Prisma e a substituição falha (o catálogo anterior fica, o que é seguro, mas nunca atualiza).
- Estado: plausível (o volume real do catálogo não está no lote).
- Recomendação: usar `createMany`/`upsert` em lote quando o volume o justificar, ou medir antes de otimizar.

### L03-24 — Regra de autorização duplicada e papel como texto livre
- Ficheiro: apps/api/src/modules/mail/domain/mail-access.ts:38
- Área: outra
- Severidade: baixo
- Descrição concreta: `canManageMailAccount` (linhas 38-42) tem corpo idêntico a `canReadMailAccount` (linhas 27-31). Qualquer alteração a uma regra tem de ser replicada à mão. O papel é `string` (linha 17) e a comparação `'OWNER'` aparece em duas linhas (30 e 41), sem tipo de união, por isso um erro de grafia (`'Owner'`) falha em silêncio (negação, o que é seguro, mas difícil de detetar).
- Cenário de falha concreto: a equipa altera a regra de leitura e esquece a de gestão; os testes de `mail-access.spec.ts` continuam a passar porque usam os mesmos valores.
- Estado: confirmado (linhas 27-31, 38-42).
- Recomendação: extrair a condição comum (titular ou OWNER com `ownerVisible`) para uma função única, e tipar o papel com união de literais.

### L03-25 — Agrupamento de remetentes sensível a maiúsculas e a variantes do nome
- Ficheiro: apps/api/src/modules/mail/domain/mail-classification.ts:68
- Área: outra
- Severidade: baixo
- Descrição concreta: `bySender` usa `message.sender` tal como vem (linha 68). `News@x.test` e `news@x.test`, ou `Loja <news@x.test>` e `news@x.test`, formam grupos separados. O ranking de limpeza (decisão de 24/12: "ranking por remetente") fica fragmentado.
- Cenário de falha concreto: o utilizador vê três entradas para a mesma loja, cada uma com menos bytes, e não as apaga em conjunto.
- Estado: plausível (o remetente é guardado em bruto; a normalização depende de como o adaptador preenche o campo, que não está no lote).
- Recomendação: normalizar o endereço (minúsculas, extrair o endereço entre `<>`) antes de agrupar, e documentar a regra.

### L03-26 — Data inválida é classificada silenciosamente como não antiga
- Ficheiro: apps/api/src/modules/mail/domain/mail-classification.ts:52
- Área: outra
- Severidade: baixo
- Descrição concreta: `ageMs` (linha 47) fica `NaN` se `receivedAt` for `Invalid Date`. `NaN > x` é falso, por isso `isOld` fica `false` sem aviso. A mensagem não é marcada como antiga e nenhum erro é registado.
- Cenário de falha concreto: um adaptador que não consegue interpretar a data da mensagem produz mensagens que nunca aparecem na limpeza de antigas, sem qualquer sinal.
- Estado: plausível (a aritmética confirma-se nas linhas 47 e 52; o adaptador não está no lote).
- Recomendação: rejeitar ou sinalizar datas inválidas na fronteira (ou lançar erro de domínio), em vez de as classificar como "não antigas".

### L03-27 — Teste de "não expõe corpo" é fraco
- Ficheiro: apps/api/src/modules/mail/domain/mail-classification.spec.ts:55
- Área: testes
- Severidade: baixo
- Descrição concreta: o teste compara apenas o conjunto de chaves do resultado (linhas 56-57). Não verifica que um corpo ou conteúdo de anexo fornecido na entrada não chega ao resultado nem ao `SubscriptionGroup`. A garantia do ADR-0055 fica sem teste de comportamento.
- Cenário de falha concreto: uma alteração que copie um campo extra da entrada para o resultado (com nome novo) passa se as chaves não forem as esperadas, mas o teste só falha se o conjunto mudar.
- Estado: confirmado (linhas 55-58).
- Recomendação: passar um objeto de entrada com campos sentinela (ex.: `body`, `attachmentContent`) e verificar que nenhum valor aparece no resultado serializado.

### L03-28 — README de mail descreve caminhos inexistentes sem os marcar como futuros
- Ficheiro: apps/api/src/modules/mail/README.md:15
- Área: outra
- Severidade: baixo
- Descrição concreta: as linhas 15-17 indicam `apps/api/test/integration/mail/`, `packages/i18n/locales/pt-PT/mail.json` e `apps/web/src/modules/mail/`. Verificado na raiz: o primeiro e o segundo não existem; o terceiro só tem `README.md`. A linha 13 também menciona `index.ts`, `manifest.ts` e `jobs/` que não existem no módulo. A secção é de "regras", mas o README declara "Estado: primeiro incremento", e AGENTS.md pede separar estado atual de intenção futura.
- Cenário de falha concreto: quem lê o README procura o teste de isolamento de mail no caminho indicado e não o encontra, ou assume que o módulo já tem interface pública.
- Estado: confirmado (ls no worktree).
- Recomendação: marcar explicitamente as regras como "a criar" ou separar a secção de estado da de intenção.

### L03-29 — README de price-tracking diz que o fetcher está por fazer
- Ficheiro: apps/api/src/modules/price-tracking/README.md:4
- Área: outra
- Severidade: baixo
- Descrição concreta: a linha 4 diz "Entregue: extração ... Por fazer: esquema, rotas, fetcher, worker, interface e textos". No entanto `extraction/fetcher.ts` existe com `safeFetch`, `checkRobots` e `fetchTransport` (linhas 52, 130 e 153), e está exportado em `extraction/index.ts`. Também existe `application/price-tracking.service.ts` com casos de uso.
- Cenário de falha concreto: quem planeia o trabalho ignora o fetcher já implementado e volta a implementá-lo, ou cria uma segunda implementação.
- Estado: confirmado (linhas 4 do README e declarações no fetcher.ts).
- Recomendação: atualizar o estado do README (fetcher e serviço existentes; por fazer: rotas, worker, interface, textos).

### L03-30 — Campo `source` de `extractProduct` indica "json-ld" mesmo quando o preço vem de meta
- Ficheiro: apps/api/src/modules/price-tracking/extraction/structured-data.ts:131
- Área: price-tracking
- Severidade: baixo
- Descrição concreta: `source: ld ? 'json-ld' : 'meta'` (linha 131). Se o JSON-LD existir mas só tiver nome, a preço e imagem vêm da meta e o `source` continua `json-ld`. Os testes não verificam este caso (structured-data.spec.ts não tem caso misto).
- Cenário de falha concreto: a origem do dado aparece errada em diagnóstico ou em relatórios de qualidade dos adaptadores.
- Estado: confirmado (linha 131).
- Recomendação: calcular a origem por campo, ou documentar que `source` é a fonte primária e não a dos campos.

### L03-31 — `RefreshResult.reason` é `string`, perdendo a tipagem dos motivos de falha
- Ficheiro: apps/api/src/modules/price-tracking/application/price-tracking.service.ts:39
- Área: price-tracking
- Severidade: baixo
- Descrição concreta: `RefreshResult` usa `reason: string` (linha 39), enquanto `AddResult` usa a união `FetchFailureReason` e outras. `refreshItem` passa `verdict.reason` e `page.reason` sem verificação (linhas 118, 121), e o chamador não consegue fazer `switch` exaustivo.
- Cenário de falha concreto: um novo motivo de falha em `extraction` não é tratado pela interface e aparece como texto cru.
- Estado: confirmado (linha 39 e linhas 118, 121, 124).
- Recomendação: tipar `reason` com a união dos motivos (`FetchFailureReason | 'robots-unavailable' | 'disallowed' | 'price-not-found'`).


### Lote 04 — achados do subagente


Caminhos relativos a `/private/tmp/claude-501/s/502352997080/scratchpad/wt-main/`. Os 30 ficheiros foram lidos por inteiro. Confirmações extra por grep: `NewObservation` (price-tracking/application/ports.ts:20-28), ausência de `index.ts`/`manifest.ts`/`test/integration/video-downloads` em video-downloads, `main.ts:27-43` e `platform/maintenance/maintenance.controller.ts:10-17`.

### L04-01 — Comparador de ordenação devolve NaN quando ambos os itens nunca foram verificados
- Ficheiro: apps/api/src/modules/price-tracking/jobs/due-items.ts:11
- Área: price-tracking
- Severidade: baixo
- Descrição concreta: `(a.lastCheckedAt?.getTime() ?? -Infinity) - (b.lastCheckedAt?.getTime() ?? -Infinity)` dá `-Infinity - -Infinity = NaN` quando ambos são `null`. A especificação do `sort` trata NaN como 0, por isso o resultado está certo, mas depende desse detalhe.
- Cenário de falha: não há falha observada hoje; uma alteração do comparador ou do motor de ordenação pode mudar a ordem entre itens nunca verificados sem que nenhum teste apanhe.
- Estado: confirmado
- Recomendação: tratar explicitamente os `null` (primeiro os nunca verificados) em vez de subtrair infinitos.

### L04-02 — `updateItem` ignora o número de linhas alteradas
- Ficheiro: apps/api/src/modules/price-tracking/infrastructure/prisma-price-tracking.repository.ts:94
- Área: price-tracking
- Severidade: médio
- Descrição concreta: `updateMany({ where: { id, householdId }, data })` não lê `count`. Se o item não existir ou pertencer a outra casa, a função termina sem erro.
- Cenário de falha: o item é removido ou não pertence à casa; a chamada "grava" o preço sem efeito, e o chamador (alertas, última verificação) assume que ficou guardado.
- Estado: confirmado
- Recomendação: verificar `count === 1` e lançar erro de não encontrado (ou usar `update` após `findFirst` com o mesmo filtro).

### L04-03 — `insertObservation` grava a observação sem validar que o item pertence à casa
- Ficheiro: apps/api/src/modules/price-tracking/infrastructure/prisma-price-tracking.repository.ts:97-99
- Área: isolamento
- Severidade: médio
- Descrição concreta: `create({ data: observation })` aceita `householdId` e `itemId` vindos do chamador (tipo `NewObservation`, ports.ts:20-28) sem confirmar que `itemId` pertence a `householdId`. Ao contrário de `findItem`/`updateItem`, o filtro de casa não aparece nesta escrita.
- Cenário de falha: um chamador com `householdId` = A e `itemId` de uma casa B cria uma observação ligada ao item de B (o repositório não o impede).
- Estado: plausível (depende de a camada de aplicação validar antes; não li esse código, fora do lote)
- Recomendação: escrever com `itemId` apenas após `findItem(householdId, itemId)`, ou usar uma escrita que inclua o filtro de casa; acrescentar teste negativo de isolamento.

### L04-04 — Comentário desatualizado em `sanitizeFileName`
- Ficheiro: apps/api/src/modules/video-downloads/domain/file-name.ts:18-19
- Área: outra
- Severidade: baixo
- Descrição concreta: o comentário diz "Remove the characters the first pass turned into '_' only at the edges of the base name", mas a linha 18 só remove espaços e pontos finais (`/[\s.]+$/`). Não remove `_`.
- Cenário de falha: quem lê assume que os `_` das bordas são removidos e pode alterar a função com base nessa premissa.
- Estado: confirmado
- Recomendação: corrigir o comentário para o que o código faz.

### L04-05 — A truncagem pode reintroduzir `..` e um ponto final antes da extensão
- Ficheiro: apps/api/src/modules/video-downloads/domain/file-name.ts:25
- Área: outra
- Severidade: baixo
- Descrição concreta: `base.slice(0, MAX_LENGTH - ext.length)` é feito depois de `replace(/\.\.+/g, '.')` e de remover pontos finais da base. O corte pode deixar um `.` no fim da base; juntando `ext` (`.mp4`) fica `..mp4`, contrariando a invariante da primeira passagem.
- Cenário de falha: um título longo com `.` na posição de corte gera um nome com `..` ou ponto antes da extensão. Não há teste para este caso (file-name.spec.ts:32-37 só testa o comprimento e a extensão).
- Estado: confirmado (linhas lidas; o efeito segue do código)
- Recomendação: aplicar a limpeza de pontos e espaços à base depois da truncagem, e testar um título com ponto na posição de corte.

### L04-06 — Número mágico na pontuação de formatos
- Ficheiro: apps/api/src/modules/video-downloads/domain/format-selection.ts:27
- Área: outra
- Severidade: baixo
- Descrição concreta: `(f.height ?? 0) * 1_000_000 + f.bitrateKbps` assume que o bitrate fica sempre abaixo de 1 000 000 kbps para que a altura domine. O pressuposto não está nomeado nem testado.
- Cenário de falha: um formato com bitrate acima do limite (improvável) passaria à frente de uma resolução superior.
- Estado: confirmado
- Recomendação: comparar por altura e depois por bitrate (ordenação composta), sem constante mágica.

### L04-07 — `isPrivateLiteral` não reconhece endereços IPv4 mapeados em IPv6
- Ficheiro: apps/api/src/modules/video-downloads/domain/source-url.ts:45-47
- Área: segurança
- Severidade: baixo
- Descrição concreta: para `http://[::ffff:127.0.0.1]/` o hostname normalizado é `[::ffff:7f00:1]`. `parseInt('', 16)` dá 0, logo `(first & 0xfe00) === 0xfc00` e `(first & 0xffc0) === 0xfe80` são falsos, e o literal não é classificado como privado. O cabeçalho do módulo diz "never a loopback, private or link-local address".
- Cenário de falha: hoje é rejeitado só por `provider-disabled` (o host não é de um fornecedor ativo). Se um fornecedor com endereço IP literal for ativado, ou a verificação de fornecedor mudar, `::ffff:127.0.0.1` ou `::ffff:169.254.169.254` passam a verificação de endereço privado.
- Estado: confirmado (função lida; o pedido não foi executado)
- Recomendação: tratar `::ffff:0:0/96` extraindo os 4 bytes finais e aplicando `isPrivateIpv4`; acrescentar caso de teste em source-url.spec.ts (a lista de `it.each` não o inclui).

### L04-08 — Porta 80 aceite também em HTTPS
- Ficheiro: apps/api/src/modules/video-downloads/domain/source-url.ts:14
- Área: segurança
- Severidade: baixo
- Descrição concreta: `ALLOWED_PORTS = {'', '80', '443'}` é aplicado a ambos os protocolos. `https://www.youtube.com:80/` passa a validação de porta.
- Cenário de falha: um URL com `https` e porta 80 é aceite; não há impacto direto, mas a regra descrita ("default ports") não é a aplicada.
- Estado: confirmado
- Recomendação: exigir `''` para https e `''`/`80` apenas para http.

### L04-09 — Teste da máquina de estados cobre só alguns pares
- Ficheiro: apps/api/src/modules/video-downloads/domain/job-state.spec.ts:6-31
- Área: testes
- Severidade: baixo
- Descrição concreta: os testes afirmam 9 transições. Não cobrem, por exemplo, `failed→completed`, `failed→cancelled`, `queued→failed`, `completed→failed`, `cancelled→running`. Uma transição indevida adicionada a `TRANSITIONS` passa sem falhar.
- Cenário de falha: alguém acrescenta `completed` a `failed` (regressão) e nenhum teste falha.
- Estado: confirmado
- Recomendação: teste parametrizado sobre a matriz completa de estados (25 pares), com a lista de permitidos fixa no teste.

### L04-10 — Decisão não testada: formato sem tamanho e filtro de tamanho em áudio
- Ficheiro: apps/api/src/modules/video-downloads/domain/format-selection.spec.ts:32-34
- Área: testes
- Severidade: baixo
- Descrição concreta: `format-selection.ts:20` deixa passar formatos com `sizeBytes: null` no filtro de tamanho. Nenhum teste fixa esta decisão. Também não há caso de `maxSizeBytes` para áudio nem empate de pontuação.
- Cenário de falha: alterar `sizeBytes null` para excluído (ou o contrário) não faz falhar nenhum teste.
- Estado: confirmado
- Recomendação: acrescentar um caso com `sizeBytes: null` e um de áudio com `maxSizeBytes`.

### L04-11 — Testes de `dueItemIds` sem fronteira e sem o limite por omissão
- Ficheiro: apps/api/src/modules/price-tracking/jobs/due-items.spec.ts:7-26
- Área: testes
- Severidade: baixo
- Descrição concreta: nenhum teste verifica um item verificado exatamente `minIntervalMs` antes (a condição é `<=`, due-items.ts:10). O limite por omissão de 50 (due-items.ts:7) também não é testado.
- Cenário de falha: trocar `<=` por `<` não faz falhar nenhum teste.
- Estado: confirmado
- Recomendação: acrescentar caso com `lastCheckedAt = now - minIntervalMs` (deve ser devido) e um teste sem o argumento `limit`.

### L04-12 — Teste de quiescência depende de um atraso fixo de 50 ms
- Ficheiro: apps/api/test/cross/quiescence.spec.ts:102
- Área: testes
- Severidade: médio
- Descrição concreta: `await new Promise((r) => setTimeout(r, 50))` espera que o servidor note o fecho do socket antes de verificar `drained: false`. Em máquina lenta ou sob carga, o fecho pode ocorrer depois; o teste fica dependente de tempo.
- Cenário de falha: em CI lento o teste passa ou falha por motivo que não é o comportamento testado (contagem do trabalho após o cliente desistir).
- Estado: confirmado
- Recomendação: esperar por um evento observável (por exemplo, `request` `close` no servidor, ou o contador de trabalho) em vez de um intervalo fixo.

### L04-13 — Diretórios temporários nunca removidos nos testes de quiescência
- Ficheiro: apps/api/test/cross/quiescence.spec.ts:18
- Área: testes
- Severidade: baixo
- Descrição concreta: `flag()` cria um diretório com `mkdtempSync` em `os.tmpdir()` por cada chamada, e nenhum `afterEach` o remove (usado em ~6 testes).
- Cenário de falha: cada execução deixa diretórios `quiesce-*` no tmp do sistema.
- Estado: confirmado
- Recomendação: registar os diretórios e apagá-los em `afterEach` (como em maintenance-global-routes-http.itest.ts).

### L04-14 — Teste de deadlock não prova que as duas operações se sobrepuseram
- Ficheiro: apps/api/test/integration/access-control.itest.ts:382-390
- Área: testes
- Severidade: médio
- Descrição concreta: a retenção é um `setTimeout` de 500 ms (linha 384). O teste aceita `['fulfilled','fulfilled']` quer a emissão tenha ocorrido durante a retenção, quer depois do commit. Não há asserção de que a emissão começou com o lock do reset já tomado (`taken` só sinaliza que o reset chegou ao `user.update`, não que a emissão bloqueou ou correu).
- Cenário de falha: se a ordem de bloqueios se inverter mas a emissão só começar após os 500 ms, o teste continua verde e o deadlock não é detetado.
- Estado: confirmado
- Recomendação: sinalizar o início da emissão antes de a retenção acabar e verificar que ficou em espera (como em `settledOrBlocked`), em vez de depender de um intervalo.

### L04-15 — Contagem exata de 403/429 em chamadas concorrentes
- Ficheiro: apps/api/test/integration/access-control.itest.ts:298-304
- Área: testes
- Severidade: baixo
- Descrição concreta: 40 chamadas concorrentes esperam exatamente 8 `403` e 32 `429`. O resultado depende de o `CredentialThrottle` contar de forma atómica antes de cada `await` (código não lido neste lote).
- Cenário de falha: se a contagem não for atómica, o teste fica intermitente.
- Estado: plausível
- Recomendação: confirmar a atomicidade no throttle e, se necessário, afirmar limites (`<= 8` de 403, total de 429 `>= 32`).

### L04-16 — Asserções de código de saída feitas sem esperar pelo comando
- Ficheiro: apps/api/test/integration/cli-commands.itest.ts:118-121
- Área: testes
- Severidade: baixo
- Descrição concreta: os testes de `reset-password` sem argumentos verificam `stderr` e `process.exitCode` logo após `await run(...)`, enquanto os outros casos usam `vi.waitFor`. Só passa se `main()` terminar de forma síncrona.
- Cenário de falha: se o comando passar a ter uma etapa assíncrona antes da mensagem, o teste falha ou passa por acaso.
- Estado: plausível
- Recomendação: usar `vi.waitFor` como nos restantes casos desta suíte.

### L04-17 — Comentário diz que nada é criado fora da base descartável, mas o teste cria bases
- Ficheiro: apps/api/test/integration/cli-commands.itest.ts:12-13
- Área: testes
- Severidade: baixo
- Descrição concreta: o cabeçalho afirma "Nada é criado fora dela", mas o teste de preflight cria e apaga `homeerp_legacy_preflight_it` no mesmo servidor (linhas 228-229 e 246).
- Cenário de falha: quem lê o comentário não espera `CREATE DATABASE`/`DROP DATABASE WITH (FORCE)` e pode não validar o alvo antes de correr a suíte.
- Estado: confirmado
- Recomendação: corrigir o comentário e referir explicitamente que a suíte cria e remove bases auxiliares `_it` no servidor de teste.

### L04-18 — Cliente da base antiga não é desligado se o teste falhar
- Ficheiro: apps/api/test/integration/cli-commands.itest.ts:231-245
- Área: testes
- Severidade: baixo
- Descrição concreta: `legacy` é criado em 231 e só é desligado em 235 (caminho feliz). O `finally` (244-247) não chama `legacy.$disconnect()`.
- Cenário de falha: se a inserção de 233-234 falhar, a ligação fica aberta até o `DROP ... WITH (FORCE)` a fechar.
- Estado: confirmado
- Recomendação: pôr o `$disconnect` no `finally`.

### L04-19 — A guarda da base de testes valida só campos do URL, não os parâmetros de consulta
- Ficheiro: apps/api/test/integration/database-guard.ts:30-37
- Área: segurança
- Severidade: médio
- Descrição concreta: a guarda confere `url.hostname` e o último segmento do caminho. Não rejeita parâmetros de consulta. Drivers PostgreSQL (libpq e derivados) aceitam parâmetros como `host`, `hostaddr` e `dbname` no URL, que podem sobrepor o alvo efetivo.
- Cenário de falha: `postgresql://127.0.0.1:5434/homeerp_it?host=db.exemplo.test` passa a guarda, e a ligação pode ir para um anfitrião remoto. Os testes criam e apagam dados (TRUNCATE, FORCE) nesse alvo. Não há teste negativo para este caso (database-guard.spec.ts).
- Estado: plausível (depende de como o Prisma/driver trata os parâmetros; não verificado)
- Recomendação: recusar qualquer parâmetro de consulta além de `schema`, e acrescentar teste negativo com `?host=`.

### L04-20 — `decodeURIComponent` pode lançar fora da mensagem da guarda
- Ficheiro: apps/api/test/integration/database-guard.ts:34
- Área: robustez
- Severidade: baixo
- Descrição concreta: um caminho com percent-encoding malformado (por exemplo `%E0`) faz `decodeURIComponent` lançar `URIError`, que não é a mensagem da guarda. A recusa acontece (é lançada uma exceção), mas com um erro pouco claro.
- Cenário de falha: quem configura `TEST_DATABASE_URL` vê "URI malformed" em vez da orientação da guarda.
- Estado: confirmado
- Recomendação: envolver em `try/catch` e lançar a mensagem de "TEST_DATABASE_URL não é válido".

### L04-21 — O bootstrap de teste duplica a configuração de `main.ts`, com valores diferentes
- Ficheiro: apps/api/test/integration/http/app.ts:56
- Área: testes
- Severidade: médio
- Descrição concreta: `sameOriginGuard(['http://localhost:5173'])` e `enableCors({ origin: ['http://localhost:5173'] })` estão fixos (linhas 56 e 58), enquanto `apps/api/src/main.ts:42` usa `config.corsOrigins`. O próprio comentário (linhas 15-22) admite que é preciso alterar os dois lados à mão.
- Cenário de falha: se `main.ts` mudar a origem (por configuração ou um parâmetro de ambiente), os testes HTTP continuam a exercitar a configuração antiga e ficam verdes; uma origem mal configurada em produção não é apanhada.
- Estado: confirmado
- Recomendação: extrair uma função `configureHttpApp(app, config)` usada por `main.ts` e por `startApp`, para que a configuração exista num só sítio.

### L04-22 — Estado de manutenção público expõe o `blockId` do trabalho de cópia
- Ficheiro: apps/api/src/platform/maintenance/maintenance.controller.ts:10-17
- Área: segurança
- Severidade: baixo
- Descrição concreta: `GET /api/v1/maintenance` é `@Public()` e devolve `phase`, `since` e `blockId` (identificador do trabalho de backup/restauro) sem sessão. O teste maintenance-global-routes-http.itest.ts:45 confirma o 200 sem autenticação.
- Cenário de falha: um cliente não autenticado vê em que fase está o restauro e o identificador interno do trabalho. Impacto baixo, mas é informação operacional exposta sem necessidade.
- Estado: confirmado
- Recomendação: devolver só `active`/`drained` ao público, ou restringir `blockId` e `phase` a sessão. Se a exposição for intencional (ecrã de manutenção), documentar a decisão.

### L04-23 — Teste de avatar com título que promete um caso que não testa
- Ficheiro: apps/api/test/integration/http/profile-avatar-http.itest.ts:43-50
- Área: testes
- Severidade: médio
- Descrição concreta: o título diz "recusa conteúdo que não é uma imagem aceite, mesmo que se diga PNG", mas o corpo envia só `dataBase64` (um SVG) e não declara tipo nenhum. A propriedade "conteúdo declarado como PNG mas que não é PNG" não é testada.
- Cenário de falha: se a validação deixar de confiar apenas nos bytes e passar a aceitar um tipo declarado, o teste continua verde.
- Estado: confirmado
- Recomendação: acrescentar caso com o tipo declarado (por exemplo `mimeType: 'image/png'`, se a API o aceitar) e conteúdo SVG, ou corrigir o título.

### L04-24 — Teste de alteração de categoria altera para a mesma categoria
- Ficheiro: apps/api/test/integration/http/remaining-routes-http.itest.ts:103-104 e 120
- Área: testes
- Severidade: médio
- Descrição concreta: `expense` e `other` são obtidos com `categoryOf(a, 'EXPENSE')`, que devolve sempre a primeira categoria de despesa da casa. A chamada `PATCH .../category` (linha 120) muda a categoria para a mesma. O teste confirma só o 200.
- Cenário de falha: `PATCH` que não guarda a categoria passa o teste.
- Estado: confirmado
- Recomendação: criar uma segunda categoria de despesa para a casa, ou ler o movimento depois da alteração e verificar `categoryId`.

### L04-25 — Título promete estorno de cartão de benefício, o teste só faz uma transferência
- Ficheiro: apps/api/test/integration/http/remaining-routes-http.itest.ts:154-186
- Área: testes
- Severidade: médio
- Descrição concreta: o título diz "e o estorno de um cartão de benefício fica ligado à compra", mas o corpo só cria uma transferência EUR→BRL (201). Não há cartão de benefício, nem estorno, nem ligação à compra.
- Cenário de falha: a cobertura declarada não existe; uma regressão no estorno de cartões de benefício não é detetada por esta suíte.
- Estado: confirmado
- Recomendação: separar em dois testes; o de estorno deve criar o cartão, a compra e o estorno e verificar a ligação.

### L04-26 — Teste de isolamento de cobranças recorrentes usa um id inexistente
- Ficheiro: apps/api/test/integration/http/remaining-routes-http.itest.ts:244-251
- Área: isolamento
- Severidade: alto
- Descrição concreta: "a outra casa não casa nem descarta uma cobrança alheia (I1)" envia `RANDOM` (`00000000-…-00aa`), um id que não existe em nenhuma casa. O 404 seria obtido com ou sem isolamento. Não é usada nenhuma cobrança da casa A.
- Cenário de falha: se `match`/`dismiss` deixarem de filtrar por `householdId`, mas continuarem a devolver 404 para ids inexistentes, o teste continua verde. Falha de isolamento real não é detetada.
- Estado: confirmado
- Recomendação: criar uma cobrança na casa A (por exemplo, via serviço ou SQL) e pedir `match`/`dismiss` com o utilizador B; esperar 404 e confirmar que a cobrança de A não mudou.

### L04-27 — Teste de isolamento de extratos de cartão usa um id inexistente
- Ficheiro: apps/api/test/integration/http/remaining-routes-http.itest.ts:277-279
- Área: isolamento
- Severidade: alto
- Descrição concreta: "a outra casa não lê o extrato de um cartão alheio (I1)" pede `/finance/cards/statements/${RANDOM}` com a sessão B. Não existe nenhum extrato de A, por isso o 404 não prova isolamento.
- Cenário de falha: um extrato de A ficaria acessível a B por erro de filtro, e o teste continuaria a passar se o id usado não existisse.
- Estado: confirmado
- Recomendação: criar um cartão e extrato na casa A, pedir o extrato com a sessão B e esperar 404; confirmar também com a sessão A que o extrato existe (controlo positivo).

### L04-28 — Título promete recusa de regra sem texto, o teste não a inclui
- Ficheiro: apps/api/test/integration/http/remaining-routes-http.itest.ts:283-296
- Área: testes
- Severidade: baixo
- Descrição concreta: o título diz "cria e lista regras de categorização, e recusa uma regra sem texto", mas o teste só cria (201) e lista (200). Não há `POST` sem `pattern`.
- Cenário de falha: a validação de `pattern` obrigatório pode ser removida sem que a suíte falhe.
- Estado: confirmado
- Recomendação: acrescentar `POST` sem `pattern` com 400, ou corrigir o título.

### L04-29 — Asserções só de código de estado onde o título promete o efeito
- Ficheiro: apps/api/test/integration/http/remaining-routes-http.itest.ts:67-80 e 120-129
- Área: testes
- Severidade: baixo
- Descrição concreta: "regista uma compra parcelada num cartão e consulta o cartão, a seguir" (53) só verifica 201 e não faz o `GET` prometido. Alterações de responsável e categoria (101-130) e a transferência (154-186) verificam apenas o código. Ninguém confirma que os dados mudaram.
- Cenário de falha: um endpoint que responde 200/201 sem gravar passa o teste.
- Estado: confirmado
- Recomendação: após cada escrita, ler o recurso e verificar o campo alterado.

### L04-30 — Teste de versão depende de variável de ambiente não controlada
- Ficheiro: apps/api/test/integration/http/remaining-routes-http.itest.ts:326-329
- Área: testes
- Severidade: baixo
- Descrição concreta: o teste espera 404 em `/api/v1/system/version` porque `SYSTEM_INFO_TOKEN` não está definido. O `startApp` não remove a variável; `apps/api/src/platform/system/system.controller.ts:22` e `env.ts:103` leem-na de `process.env`.
- Cenário de falha: um programador com `SYSTEM_INFO_TOKEN` no ambiente vê o teste falhar sem relação com o código.
- Estado: plausível
- Recomendação: `vi.stubEnv('SYSTEM_INFO_TOKEN', '')` (ou `delete`) no próprio teste.

### L04-31 — Isolamento testado só para contas e movimentos, num ficheiro que cobre oito leituras
- Ficheiro: apps/api/test/integration/global-visibility.itest.ts:182-189
- Área: isolamento
- Severidade: médio
- Descrição concreta: o único teste negativo de isolamento verifica `accounts.assertVisible` e `transactions.assertVisible`. Não há teste negativo para `cards.assertCardVisible`, `refunds.candidates`, `pairing.candidates`, `dashboard.summary` nem `reports.monthly`, apesar de o ficheiro testar a visibilidade delas (linhas 141-180).
- Cenário de falha: um filtro de `householdId` em cartões ou reembolsos pode ser removido sem que a suíte falhe.
- Estado: confirmado
- Recomendação: acrescentar, para cada leitura testada, um caso em que a casa B (com dados próprios) não vê os de A.

### L04-32 — Expressão confusa para obter o titular do cartão
- Ficheiro: apps/api/test/integration/global-visibility.itest.ts:143-151
- Área: outra
- Severidade: baixo
- Descrição concreta: `holderPersonId: (w.brunoAccount && (await prisma.financialAccount.findUniqueOrThrow(...)).holderPersonId) ?? undefined` faz uma consulta à base para obter o titular de uma conta cujo id já é conhecido, e a guarda `w.brunoAccount &&` nunca é falsa.
- Cenário de falha: não há falha; a expressão é difícil de ler e pode esconder que o `world()` já devolve o id da pessoa (não o devolve; `bruno` não é exposto).
- Estado: confirmado
- Recomendação: devolver `brunoId` em `world()` e usá-lo diretamente.

### L04-33 — Teste do catálogo aceita qualquer erro como prova de transação
- Ficheiro: apps/api/test/integration/game-deals/free-offer-catalog.itest.ts:57
- Área: testes
- Severidade: baixo
- Descrição concreta: `rejects.toThrow()` aceita qualquer exceção. Não se verifica que a falha veio da escrita na base (por exemplo, violação de `NOT NULL` em `supplierId`) e não de uma validação anterior.
- Cenário de falha: se o store deixar de chegar à escrita, o teste continua verde e a garantia "mantém o catálogo anterior" fica por provar.
- Estado: plausível
- Recomendação: verificar a classe ou o código de erro do Prisma (`P2011`/`P2012` ou o erro concreto) e acrescentar um caso em que a falha ocorre a meio de uma lista de várias ofertas.

### L04-34 — Validação de DTO: os casos "aceita" passam para qualquer campo sem validador
- Ficheiro: apps/api/test/cross/input-validation.spec.ts:22-25
- Área: testes
- Severidade: baixo
- Descrição concreta: `invalid()` usa `validate()` sem `whitelist` nem `forbidNonWhitelisted`. Um campo sem nenhum decorador não gera erro, por isso as asserções de valores válidos (linhas 68, 85, 90, 110) passam para qualquer campo sem validação. Só os casos inválidos provam que o validador existe.
- Cenário de falha: um campo que perde todos os decoradores continua a aceitar valores inválidos se a lista de inválidos não o cobrir.
- Estado: plausível
- Recomendação: usar `forbidUnknownValues`/`whitelist` ou verificar que o campo tem metadados de validação antes de testar valores válidos.

### L04-35 — Cast `as never` para contornar o tipo no teste de texto de recusa
- Ficheiro: apps/api/test/cross/user-text-codes.spec.ts:20
- Área: testes
- Severidade: baixo
- Descrição concreta: `expenseProblem({ kind: 'INCOME' } as never)` contorna o tipo da entrada. O teste não documenta que a função só lê `kind`, e um campo renomeado não seria detetado pelo compilador.
- Cenário de falha: a função passa a exigir outro campo e o teste continua a compilar, devolvendo um resultado enganador.
- Estado: confirmado
- Recomendação: construir uma entrada tipada (`{ kind: 'INCOME', ... }`) com a forma completa, ou `Pick<...>`.

### L04-36 — Acesso `[0]!` sem verificar o tamanho da lista
- Ficheiro: apps/api/test/integration/household-today.itest.ts:211
- Área: testes
- Severidade: baixo
- Descrição concreta: `(await contracts.list(w.h))[0]!.expectedToday` assume que a lista tem um item e não verifica o comprimento. Se a lista vier vazia, a falha é um `TypeError` em vez de uma asserção clara.
- Cenário de falha: um contrato não criado, ou criado noutra casa, dá uma mensagem de erro enganadora.
- Estado: confirmado
- Recomendação: `expect(list).toHaveLength(1)` antes de ler o primeiro item.

### L04-37 — Non-null assertion sobre o cookie de sessão
- Ficheiro: apps/api/test/integration/http/app.ts:108
- Área: testes
- Severidade: baixo
- Descrição concreta: `.find((c) => c.startsWith('home_erp_session='))!` assume que o cookie existe. Se o registo responder sem cookie, `cookie.split` lança um `TypeError` em vez de uma falha que diga o que faltou.
- Cenário de falha: uma regressão no cookie de sessão aparece como erro de implementação do helper, sem indicar o cookie.
- Estado: confirmado
- Recomendação: `expect(cookie).toBeDefined()` antes do `split`.

### L04-38 — Helper `__metadata` devolve `undefined` em silêncio sem `Reflect.metadata`
- Ficheiro: apps/api/test/integration/decorator-helpers.setup.ts:8-13
- Área: outra
- Severidade: baixo
- Descrição concreta: se `Reflect.metadata` não existir, `__metadata` devolve `undefined` sem aviso. Os metadados de tipo deixam de ser emitidos e a injeção do Nest falha mais tarde, com mensagem pouco clara.
- Cenário de falha: a ordem de carregamento de `reflect-metadata` muda e a suíte falha com um erro de injeção sem relação com o helper.
- Estado: plausível
- Recomendação: lançar erro explícito se `Reflect.metadata` não for uma função (ou garantir que `reflect-metadata` é importado antes).

## Resumo por severidade

- alto: 2 (L04-26, L04-27)
- médio: 10 (L04-02, L04-03, L04-12, L04-14, L04-19, L04-21, L04-23, L04-24, L04-25, L04-31)
- baixo: 26 (restantes)
- total: 38

## Ficheiros não lidos por inteiro

Nenhum. Os 30 ficheiros do lote foram lidos com a ferramenta Read até ao fim.


### Lote 05 — achados do subagente


Código: worktree origin/main 8c52a256 em /private/tmp/claude-501/s/502352997080/scratchpad/wt-main
Lista: /private/tmp/claude-501/s/502352997080/scratchpad/lot-05.txt (32 ficheiros, todos lidos por inteiro)

Caminhos relativos a apps/ na raiz do worktree.

### L05-01 — Mecanismo de descarregamento ligado ao servidor e à UI com ADR por aceitar
- Ficheiro: apps/instagram-downloader/README.md:39-40 (ver também docs/decisions/ADR-0053-adaptador-de-descarregamento-instagram.md:3)
- Área: instagram-downloader
- Severidade: alto
- Descrição: o README diz que "qualquer mecanismo de download exige decisão explícita do proprietário antes de ser usado ou distribuído" e que os termos da Meta "ainda não foram consultados" (README:29-30). O ADR-0053 está em "Estado: proposto. Não aceite pelo proprietário." (linha 3). Mesmo assim, o repositório já tem o adaptador yt-dlp (src/download.ts), um servidor com rotas /api/resolve e /api/download (src/server.ts:84, 110, 123), uma UI que as chama (src/public/app.js:38, 64) e uma imagem Docker com yt-dlp e ffmpeg instalados (Dockerfile:11-14).
- Cenário de falha: a imagem ou o servidor são montados e expostos sem a decisão do proprietário, porque o código não tem nenhum bloqueio que dependa do estado do ADR.
- Estado: confirmado (linha do ADR e do README; ligações verificadas com grep).
- Recomendação: remover ou desativar as rotas e a UI até o ADR ser aceite, ou registar explicitamente no README que o mecanismo é experimental e não distribuível. Levar a questão ao proprietário antes de avançar.

### L05-02 — README e descrição do package.json desatualizados
- Ficheiro: apps/instagram-downloader/README.md:3-5, 33, 52; apps/instagram-downloader/package.json:7
- Área: outra
- Severidade: médio
- Descrição: o README diz "Ainda não há interface, documentação legal nem Docker" (3-5), "Docker, CI específico..." por fazer (33) e "esta imagem ainda não expõe um serviço HTTP" (52). O package.json diz "Ainda sem download nem interface" (7). Mas existem src/server.ts, src/public/ (index.html, app.js), Dockerfile e src/download.ts. Os documentos descrevem um estado que já não é verdade, e AGENTS.md pede que o current-state reflita o estado real.
- Cenário de falha: quem lê o README conclui que não há servidor nem download ligado, quando há ambos.
- Estado: confirmado.
- Recomendação: atualizar o README e a descrição do package.json para o estado real, separando o que existe do que falta.

### L05-03 — A imagem Docker corre só parte das suites de teste
- Ficheiro: apps/instagram-downloader/Dockerfile:25
- Área: testes
- Severidade: médio
- Descrição: o CMD corre `src/url.spec.ts` e `src/download.spec.ts`. O script `test` do package.json (`node --test src/*.spec.ts`) inclui também `src/server.spec.ts`, que tem os testes de validação (400 sem detalhes internos, 405, limpeza da pasta temporária). Esses testes não correm na imagem.
- Cenário de falha: uma regressão no servidor (por exemplo, a remoção do `rm` da pasta temporária) passa no `docker run` e só aparece em `pnpm test`, ou não aparece em lado nenhum.
- Estado: confirmado.
- Recomendação: o CMD usar o mesmo glob do package.json (ou `node --test src/*.spec.ts`).

### L05-04 — exec-runner.ts sem teste e sem utilizador no repositório
- Ficheiro: apps/instagram-downloader/src/exec-runner.ts:11 (createExecRunner) e :38 (createTempWorkDir)
- Área: instagram-downloader
- Severidade: baixo
- Descrição: `createExecRunner` e `createTempWorkDir` não são importados por nenhum ficheiro do repositório (grep em todo o worktree), e nenhum spec os exerce. O ramo de timeout (`killed && signal`, linha 23) e o ramo de código não-zero (linha 27) nunca são testados. Não existe um ponto de entrada que monte YtDlpDownloader com createExecRunner e createRequestHandler.
- Cenário de falha: a lógica de timeout (que devolve `ETIMEDOUT`, que por sua vez vira `timeout` em download.ts:76) pode regredir sem que nenhum teste falhe.
- Estado: confirmado.
- Recomendação: ou testar o runner (processo que excede o timeout, código de saída não-zero) ou marcá-lo como ainda não ligado.

### L05-05 — Filtro de caminhos devolvidos pelo yt-dlp sem teste
- Ficheiro: apps/instagram-downloader/src/download.ts:82-87 (e 52-54 para o erro de createWorkDir)
- Área: segurança
- Severidade: médio
- Descrição: o único controlo que impede o yt-dlp de devolver caminhos fora da pasta de trabalho é `startsWith(`${workDir}/`)` (linha 85). Os cinco testes de download.spec.ts não cobrem: linhas fora de workDir, stdout vazio com código 0 (linha 87), nem falha de createWorkDir (linhas 52-54, que deve devolver `unavailable`).
- Cenário de falha: se o filtro for removido ou enfraquecido (por exemplo, passar a `includes`), nenhum teste falha, e um caminho fora da pasta pode chegar ao servidor, que o serve em /api/download.
- Estado: confirmado (leitura integral de download.spec.ts: cinco testes, nenhum com estes casos).
- Recomendação: acrescentar testes para stdout com um caminho fora de workDir, stdout vazio com código 0 e createWorkDir a falhar.

### L05-06 — Asserção redundante e fraca no teste de não exposição de erros
- Ficheiro: apps/instagram-downloader/src/download.spec.ts:94
- Área: testes
- Severidade: baixo
- Descrição: `assert.ok(!JSON.stringify(result).includes('token'))` repete o que a linha 93 (`deepEqual` com `unavailable`) já garante. A verificação de substring só procura a palavra "token", por isso não apanharia uma fuga do caminho do binário (`/secret/path/yt-dlp`) nem do valor `abc` que a mensagem de erro contém.
- Cenário de falha: a asserção dá uma falsa sensação de cobertura de "não expõe detalhes", porque só a igualdade na linha 93 é que protege de facto.
- Estado: confirmado.
- Recomendação: remover a linha 94 ou substituí-la por uma verificação que procure o texto da exceção original.

### L05-07 — Pesquisa em objeto literal com chaves do protótipo
- Ficheiro: apps/instagram-downloader/src/public/app.js:29 (e 49 para KIND_LABELS)
- Área: validação
- Severidade: baixo
- Descrição: `MESSAGES[code] || ...` e `KIND_LABELS[body.kind] || ...` procuram chaves em objetos literais, o que inclui propriedades herdadas. Um `code` com valor `constructor` devolve uma função, que depois vai para `textContent`.
- Cenário de falha: se o servidor devolver um código como `constructor` ou `toString`, a mensagem mostra o texto de uma função em vez da mensagem genérica. O servidor é controlado pelo projeto, por isso o impacto é pequeno.
- Estado: plausível (depende de o servidor enviar esses valores).
- Recomendação: usar `Object.hasOwn(MESSAGES, code)` ou um `Map`.

### L05-08 — Pedido de descarregamento sem timeout no cliente
- Ficheiro: apps/instagram-downloader/src/public/app.js:63-73
- Área: validação
- Severidade: baixo
- Descrição: o `fetch` de /api/download não tem `AbortController` nem timeout. O botão fica desativado e o estado "A descarregar…" fica à espera enquanto a ligação não fechar. O timeout do yt-dlp está só no servidor.
- Cenário de falha: um proxy ou uma ligação suspensa deixam a página presa, sem mensagem de erro e sem forma de recuperar sem recarregar.
- Estado: plausível.
- Recomendação: abortar o pedido ao fim de um limite maior que o do servidor, com a mensagem `timeout`.

### L05-09 — Versão do yt-dlp instalada sem verificação de hashes
- Ficheiro: apps/instagram-downloader/Dockerfile:13
- Área: segurança
- Severidade: baixo
- Descrição: `pip install "yt-dlp==${YT_DLP_VERSION}"` fixa a versão mas não verifica hashes (`--require-hashes`). O ffmpeg vem do apt sem versão fixa (linha 7).
- Cenário de falha: um pacote substituído no índice (ou uma versão republicada) é instalado sem que a build falhe.
- Estado: confirmado (facto do comando); o impacto depende do modelo de ameaça.
- Recomendação: usar um ficheiro de requisitos com hashes, ou aceitar o risco explicitamente no README.

### L05-10 — Limpeza global de utilizadores e households no seed de teste
- Ficheiro: apps/api/test/integration/seed-demo.itest.ts:31 (e 69-71 para o afterAll)
- Área: testes
- Severidade: médio
- Descrição: `reset()` executa `TRUNCATE core.users, core.households CASCADE` antes de cada teste. Apaga todos os utilizadores e households da base partilhada, não só os criados por este ficheiro. O afterAll só desliga o cliente e não repõe nada. A guarda de base descartável protege contra a base errada, mas não protege os outros ficheiros da mesma base.
- Cenário de falha: a configuração corre os ficheiros em série (fileParallelism: false), por ordem alfabética, e session-logout.itest.ts corre logo a seguir a seed-demo.itest.ts. Qualquer ficheiro que dependa de dados criados por um ficheiro anterior passa a falhar conforme a ordem.
- Estado: confirmado (código); o efeito concreto noutros ficheiros é plausível.
- Recomendação: apagar só os dados criados pelo próprio ficheiro, ou isolar o seed numa base própria.

### L05-11 — Teste de recusa do seed aceita a falha do processo como sucesso
- Ficheiro: apps/api/test/integration/seed-demo.itest.ts:121-123 (causa em :62)
- Área: testes
- Severidade: médio
- Descrição: `runSeed` devolve `result.status ?? -1` (linha 62). Se o `pnpm` não arrancar, o código é -1. O teste "recusa correr com NODE_ENV=production" só exige `not.toBe(0)`, e -1 passa. As duas asserções seguintes (linhas 122-123) também passam, porque sem seed não há utilizador de demonstração nem administrador.
- Cenário de falha: o teste passa sem nunca ter corrido o seed em produção, por exemplo com o pnpm ausente ou com um erro de carregamento.
- Estado: confirmado.
- Recomendação: exigir o código de saída exato da recusa (1) e a mensagem de recusa, e distinguir falha de arranque de recusa.

### L05-12 — Teste de "membro" usa um utilizador inexistente
- Ficheiro: apps/api/test/integration/people.itest.ts:141, 143-147
- Área: testes
- Severidade: médio
- Descrição: `member = { userId: newId(), householdId: admin.householdId }` não corresponde a nenhum utilizador real. O teste "can only be managed by the instance administrator" trata o membro exatamente como o "stranger" (linha 140), também ele um id aleatório. Não prova que um membro com papel MEMBER, criado por convite, é recusado nas operações de convite.
- Cenário de falha: se o serviço passar a aceitar membros e recusar só desconhecidos, este teste continua a passar.
- Estado: confirmado.
- Recomendação: registar um membro por convite (como nos outros testes do ficheiro) e usar o seu userId real.

### L05-13 — Asserção que depende da ordem dos testes
- Ficheiro: apps/api/test/integration/people.itest.ts:55
- Área: testes
- Severidade: baixo
- Descrição: `expect(list).toEqual([expect.objectContaining({...})])` exige que a household do administrador tenha exatamente uma pessoa. Só é verdade porque este teste corre antes de qualquer `people.create` no mesmo `admin.householdId` (linha 61 e seguintes). A ordem é a predefinida do vitest, mas o teste não se protege disso.
- Cenário de falha: um `.only` num teste posterior, ou uma reordenação, faz o teste falhar sem que o código tenha mudado.
- Estado: confirmado.
- Recomendação: usar uma household própria no teste, ou verificar a presença da pessoa do administrador sem exigir a lista exata.

### L05-14 — Helper com nome enganador
- Ficheiro: apps/api/test/integration/people.itest.ts:50
- Área: outra
- Severidade: baixo
- Descrição: `const users = (householdId) => prisma.householdMembership.count(...)` conta membros de uma household, não utilizadores. O uso em :95 e :104 depende desse significado.
- Cenário de falha: leitor conclui que o número é de `core.users`, e a asserção de `before + 1` fica mal interpretada.
- Estado: confirmado.
- Recomendação: renomear para `memberships`.

### L05-15 — Comentário não corresponde ao ator do teste
- Ficheiro: apps/api/test/integration/people.itest.ts:379-380
- Área: outra
- Severidade: baixo
- Descrição: o comentário diz "Another member cannot rename someone who has a login", mas o ator é `admin.userId`, o OWNER (linha 55). A recusa depende de a pessoa ter login, não do papel de quem pede.
- Cenário de falha: quem lê conclui que a regra é sobre membros comuns e deixa de testar o caso do owner.
- Estado: confirmado.
- Recomendação: corrigir o comentário, e acrescentar o caso de um MEMBER real se a regra o abranger.

### L05-16 — Casos de recusa de parcelamento sem verificar o motivo
- Ficheiro: apps/api/test/integration/input-validation.itest.ts:330 (também 358-359, 375-387)
- Área: testes
- Severidade: médio
- Descrição: o `it.each` de DOM-011/FIN-007/FIN-008/FIN-009 chama `refused(...)` sem regex de mensagem. A função `refused` só verifica `BadRequestException` quando não recebe mensagem. O próprio comentário da linha 328 diz que, sem um cartão em ienes, a recusa seria "por outra razão", mas o teste não verifica qual é a razão. O mesmo acontece no caso de câmbio zero (375-387) e na transferência com valor recebido contraditório (358-359).
- Cenário de falha: um plano é recusado por um erro não relacionado (por exemplo, o cartão errado ou um campo em falta) e o teste continua verde.
- Estado: confirmado.
- Recomendação: passar uma regex de mensagem específica em cada caso do `it.each`.

### L05-17 — Oráculo com ramo morto e nome pouco claro
- Ficheiro: apps/api/test/integration/input-validation.itest.ts:336
- Área: testes
- Severidade: baixo
- Descrição: `cents` usa `padEnd` com um cálculo que nunca atua, porque os valores chegam sempre por `toFixed(2)` (linha 346) e por isso têm sempre duas casas. O cálculo é difícil de ler e o código morto dá a impressão de que trata outros formatos.
- Cenário de falha: não há falha direta; o oráculo fica mais difícil de manter e pode ser lido de forma errada.
- Estado: confirmado.
- Recomendação: simplificar para `BigInt(v.replace('.', ''))` com a entrada garantida em duas casas, e documentar essa precondição.

### L05-18 — Teste de isolamento de cursor não consegue falhar pelo motivo que descreve
- Ficheiro: apps/api/test/integration/list-cursor.itest.ts:68-72
- Área: isolamento
- Severidade: baixo
- Descrição: o teste "another household gets none of these rows, even with their cursor" usa uma household nova, sem movimentos (`makeHousehold`), e o cursor da household A. A lista é filtrada por household, por isso devolve sempre [], com ou sem validação do cursor. A asserção não distingue um cursor de outra household de um cursor inexistente. A versão útil desta verificação está nas linhas 118-131.
- Cenário de falha: o nome sugere uma proteção que o teste não exerce.
- Estado: confirmado.
- Recomendação: colocar movimentos na household B e comparar com um cursor desconhecido, como faz o teste das linhas 118-131, ou remover este teste.

### L05-19 — Casts `as never` que contornam os tipos dos serviços
- Ficheiro: apps/api/test/integration/list-cursor.itest.ts:137 (e 147); apps/api/test/integration/session-logout.itest.ts:68, 72
- Área: testes
- Severidade: baixo
- Descrição: `new TransactionsService(logged as never, ...)` e `new AuthController(auth, prisma, {} as never)` escondem o tipo esperado pelo construtor. No segundo caso, o terceiro argumento é um objeto vazio; se o controller o usar num caminho futuro, o teste falha de forma confusa.
- Cenário de falha: uma mudança na assinatura do construtor deixa de ser detetada pelo compilador nestes testes.
- Estado: confirmado.
- Recomendação: construir as dependências com o tipo correto, ou usar um tipo parcial explícito.

### L05-20 — Trigger global em core.sessions sem limpeza prévia
- Ficheiro: apps/api/test/integration/session-logout.itest.ts:39-42 (chamadas em 53, 70, 83 fora de try)
- Área: testes
- Severidade: baixo
- Descrição: `failSessionRevocation` faz `CREATE OR REPLACE FUNCTION` e `CREATE TRIGGER` sem `DROP TRIGGER IF EXISTS` antes. O trigger atua em todas as linhas de core.sessions, não só nas do teste. A chamada de `failSessionRevocation` está fora do try/finally, por isso uma falha a meio não passa pelo restauro.
- Cenário de falha: se o processo de testes for interrompido entre a criação e o restauro, o trigger fica na base e a execução seguinte falha em `CREATE TRIGGER` ("already exists") em vez de testar a sessão.
- Estado: plausível (exige uma interrupção do processo).
- Recomendação: fazer `DROP TRIGGER IF EXISTS` antes de criar, e mover a criação para dentro do try.

### L05-21 — Comentários em português em código, contra a convenção do projeto
- Ficheiro: apps/api/test/integration/maintenance-reconnect.itest.ts:18 (exemplos adicionais: instance-language.itest.ts:1, 52, 100; seed-demo.itest.ts:9-18, 29, 57; main-bootstrap.itest.ts:5-10, 37)
- Área: outra
- Severidade: baixo
- Descrição: AGENTS.md diz que "comentários de código ... em inglês". Estes ficheiros têm JSDoc e comentários de linha em português. Outros ficheiros do mesmo lote (list-cursor, session-logout, people) já estão em inglês, por isso a prática não é uniforme.
- Cenário de falha: não há falha funcional; é divergência da convenção.
- Estado: confirmado.
- Recomendação: traduzir os comentários de código para inglês (os textos das descrições de teste podem continuar em português, se for essa a prática).

### L05-22 — Arranque da aplicação altera variáveis de ambiente do processo sem restauro
- Ficheiro: apps/api/test/integration/main-bootstrap.itest.ts:40-47, 49
- Área: testes
- Severidade: baixo
- Descrição: o teste escreve `DATABASE_URL`, `SESSION_SECRET`, `API_PORT`, `API_HOST` e `NODE_ENV = 'development'` no `process.env` e importa `src/main` sem os restaurar nem fechar o servidor. O comentário diz que o ficheiro é próprio, mas o processo é partilhado pelos ficheiros seguintes em série.
- Cenário de falha: um ficheiro posterior que dependa de `NODE_ENV` ou de `DATABASE_URL` pode ver valores deste teste.
- Estado: plausível.
- Recomendação: guardar e restaurar as variáveis no afterAll, ou correr este ficheiro num processo próprio.

### L05-23 — Comentários de configuração do vitest que não correspondem à configuração
- Ficheiro: apps/api/vitest.config.ts:11-12 (referência a `apps/api/.env.integration`, que não existe) e :15 (diz "(all: true)", opção que o ficheiro não define); apps/backup-agent/vitest.config.ts:10 (mesmo "all: true")
- Área: outra
- Severidade: baixo
- Descrição: `apps/api/.env.integration` não existe no worktree (ls devolve erro). O comentário "(all: true)" descreve uma opção de cobertura que não está na configuração (grep sem resultados em `all:`).
- Cenário de falha: quem configura o ambiente segue uma referência que não existe, e acredita numa opção de cobertura que não está ativa.
- Estado: confirmado (ficheiro inexistente e ausência da opção); a semântica exata de `all` na versão do vitest é plausível.
- Recomendação: atualizar os comentários para o que a configuração realmente faz.

### L05-24 — Comentário diz que copia as opções do tsconfig, mas as opções estão duplicadas
- Ficheiro: apps/api/vitest.decorator-transform.ts:23-33 (comentário em :11)
- Área: outra
- Severidade: baixo
- Descrição: o comentário diz que o plugin transpila "com as opções de `tsconfig.json`", mas `compilerOptions` está escrito à mão (ES2023, experimentalDecorators, emitDecoratorMetadata, esModuleInterop). Não lê o tsconfig.json. Se o tsconfig mudar (por exemplo, o target), o transformador dos testes diverge sem aviso.
- Cenário de falha: uma diferença de target ou de opções entre testes e build que não aparece em nenhum teste.
- Estado: confirmado.
- Recomendação: ler as opções do tsconfig.json com `ts.readConfigFile`/`parseJsonConfigFileContent`, ou corrigir o comentário.

### L05-25 — Build do backup-agent inclui o teste de integração
- Ficheiro: apps/backup-agent/tsconfig.build.json:4
- Área: outra
- Severidade: médio
- Descrição: `exclude` só retira `src/**/*.spec.ts`. Existe `apps/backup-agent/src/restore-leftovers.itest.ts`, que é compilado para `dist/` (o script `build` usa este tsconfig). O ficheiro importa de vitest, que é uma devDependency.
- Cenário de falha: o artefacto de produção (`dist/`) contém código de teste. Se alguém importar esse módulo em produção, falha por falta de vitest. Mesmo sem importação, o build passa a depender de tipos de desenvolvimento.
- Estado: confirmado (exclude na linha 4; ficheiro existe em src/).
- Recomendação: acrescentar `src/**/*.itest.ts` ao `exclude`.

### L05-26 — Variável de ambiente stubbed sem restauro
- Ficheiro: apps/api/test/integration/instance-language.itest.ts:15 (padrão igual em people.itest.ts:20 e session-logout.itest.ts:14)
- Área: testes
- Severidade: baixo
- Descrição: `vi.stubEnv('SESSION_SECRET', ...)` não tem `vi.unstubAllEnvs()` no afterAll.
- Cenário de falha: se o vitest não isolar o `process.env` entre ficheiros do mesmo worker, o valor de teste pode ficar para ficheiros seguintes. Não confirmado.
- Estado: plausível.
- Recomendação: adicionar `vi.unstubAllEnvs()` no afterAll de cada ficheiro.

### L05-27 — Fatiamento de SQL sem verificar que o marcador existe
- Ficheiro: apps/api/test/integration/card-statements.itest.ts:370 e 1053 (consumidores do helper, fora deste lote; o helper está em migration-replay.ts:8-12)
- Área: testes
- Severidade: baixo
- Descrição: `sql.slice(sql.indexOf('DO $$'))` não verifica se `indexOf` devolve -1. Nesse caso, `slice(-1)` executa só o último carácter do ficheiro de migração, sem erro explícito. O helper `replayMigrationSql` (migration-replay.ts:10-11) aceita qualquer texto e não valida o resultado.
- Cenário de falha: se o texto da migração mudar e o marcador desaparecer, o teste executa um fragmento sem sentido e pode falhar de forma enganadora, ou passar sem replicar nada.
- Estado: plausível (a linha 370 foi confirmada por grep, não por leitura integral de card-statements.itest.ts).
- Recomendação: falhar explicitamente quando o marcador não existe.

---

Descartado nesta revisão: a suposta fuga da pasta temporária em download.ts/exec-runner.ts. A limpeza existe em src/server.ts:123 (rm), fora deste lote.


### Lote 06 — achados do subagente


Ficheiros lidos por inteiro: os 32 da lista.

### L06-01 — Busca em objeto literal aceita nomes de propriedades herdadas como categoria de conteúdo
- Ficheiro: apps/instagram-downloader/src/url.ts:78 (lookup), :88 (saída com `pathInfo.segment`)
- Área: instagram-downloader
- Severidade: médio
- Descrição concreta: `CONTENT_PATHS` é um literal simples. `CONTENT_PATHS[first]` com `first` = `constructor`, `toString`, `valueOf`, `hasOwnProperty` ou `__proto__` devolve uma função herdada, que passa o teste `pathInfo === undefined`. `kind` e `segment` ficam `undefined`, e o resultado é `ok: true`. O módulo promete (cabeçalho, linhas 4-6) que o URL canónico é reconstruído a partir de partes validadas; aqui não é.
- Cenário de falha concreto: `{"url":"https://www.instagram.com/constructor/AbCdE/"}` para `/api/resolve` devolve 200 com `canonicalUrl` `https://www.instagram.com/undefined/AbCdE/` e sem `kind` (JSON omite a chave). Em `/api/download` o downloader recebe esse URL malformado.
- Estado: confirmado (verifiquei a linha 78 e a linha 88 no ficheiro; não executei código).
- Recomendação: usar `Map`, `Object.hasOwn(CONTENT_PATHS, first)` ou objeto sem protótipo, e acrescentar teste em url.spec.ts com `constructor`, `__proto__` e `toString` (hoje não existe nenhum teste deste caso).

### L06-02 — Handler MCP sem tratamento de erros: rejeição não tratada pode derrubar o processo
- Ficheiro: apps/mcp-server/src/server.ts:116-123 (sem try/catch em `handle`); apps/mcp-server/src/main.ts:18 (`void handler(req, res)`)
- Área: mcp-server
- Severidade: médio
- Descrição concreta: `handle` é `async` e só protege a leitura do corpo (linhas 93-99) e a probe OAuth (103-114). `await server.connect(transport)` (122) e `await transport.handleRequest(req, res, body)` (123) não têm proteção. Em main.ts a promessa é descartada com `void`, pelo que uma exceção vira `unhandledRejection`, que no Node moderno termina o processo. O servidor não tem nenhum handler de `unhandledRejection`.
- Cenário de falha concreto: um pedido POST /mcp com cabeçalho `Authorization: Bearer <qualquer>` e corpo que faz o SDK lançar (o transporte só valida parte do JSON-RPC) derruba o servidor, e todas as sessões dos outros clientes param. Não confirmei que o SDK 1.32.3 lança nestes casos; por isso o achado é plausível e não confirmado.
- Estado: plausível
- Recomendação: envolver o corpo de `handle` em try/catch que responda 500 com `GENERIC_FAILURE` (sem stack trace) quando `!res.headersSent`, e/ou tratar as promessas em main.ts. Acrescentar teste de pedido malformado que prove que o processo continua a responder.

### L06-03 — Metadados OAuth publicam só a origem do servidor de autorização
- Ficheiro: apps/mcp-server/src/config.ts:46-58 (linha 58: `authorizationServer: authorizationServer.origin`)
- Área: mcp-server
- Severidade: médio
- Descrição concreta: `MCP_AUTHORIZATION_SERVER` aceita um URL com caminho, mas só a origem é guardada e publicada em `authorization_servers` (RFC 9728). Um emissor com caminho (ex.: `https://auth.exemplo/realm-x`) fica truncado para `https://auth.exemplo`, e o cliente procura metadados no emissor errado. O teste config-public.spec.ts só cobre o caso sem caminho.
- Cenário de falha concreto: com `MCP_AUTHORIZATION_SERVER=https://auth.exemplo/realms/casa`, o cliente recebe `authorization_servers: ["https://auth.exemplo"]` e a descoberta falha sem mensagem clara.
- Estado: plausível (depende de o emissor usar caminho, o que não é verificável aqui)
- Recomendação: guardar o URL completo sem barra final (`authorizationServer.toString()` normalizado), ou documentar e validar explicitamente que só se aceita origem, com teste que recuse caminho.

### L06-04 — createErpClient aceita http para qualquer host (token em claro)
- Ficheiro: apps/mcp-server/src/erp-client.ts:53
- Área: segurança
- Severidade: baixo
- Descrição concreta: a validação de esquema aceita `http:` sem verificar loopback. Config.ts (linhas 82-84) aplica essa regra, mas só no arranque. Qualquer outro chamador de `createErpClient` envia o token de leitura em claro para um host remoto, contra o comentário de config.ts:75.
- Cenário de falha concreto: um futuro chamador com `createErpClient('http://api.exemplo.pt/api/v1')` não recebe erro e envia `Authorization: Bearer ...` em claro.
- Estado: confirmado (verifiquei a linha 53; a restrição existe apenas em config.ts)
- Recomendação: repetir a regra (https, ou http só para loopback) dentro de `createErpClient`, para que a proteção não dependa do chamador.

### L06-05 — Caminhos de erro do transporte MCP sem teste (413, JSON inválido)
- Ficheiro: apps/mcp-server/src/server.ts:93-99 e 221-244; ausência em apps/mcp-server/src/server.spec.ts (testes de transporte em :117-159)
- Área: testes
- Severidade: baixo
- Descrição concreta: nenhum teste envia corpo acima de 256 KB (413) nem JSON inválido (400) para /mcp. O ramo `req.destroy()` seguido de `sendJson(413)` pode não chegar ao cliente, porque o socket já foi destruído; sem teste isto não se verifica.
- Cenário de falha concreto: um POST de 300 KB com token válido pode receber reset de ligação em vez de 413, e nenhum teste falha.
- Estado: confirmado (ausência verificada no ficheiro completo); o comportamento do socket é plausível.
- Recomendação: acrescentar dois testes em server.spec.ts: corpo grande devolve 413 e JSON inválido devolve 400.

### L06-06 — Nome de ficheiro de teste engana: «allowlist» cobre só orçamentos e totais
- Ficheiro: apps/mcp-server/src/projections-allowlist.spec.ts:4 (`describe`) e :31-40
- Área: testes
- Severidade: baixo
- Descrição concreta: o nome sugere uma verificação de allowlist de todas as projeções, mas o ficheiro só testa `projectBudgetStatus` e `projectTotals`. As restantes allowlists estão em projections.spec.ts e projections-read-tools.spec.ts. Quem procurar a allowlist num sítio só não a encontra.
- Estado: confirmado
- Recomendação: renomear para `projections-budget-totals.spec.ts` ou mover os casos para o ficheiro de allowlist geral.

### L06-07 — Teste de «sem OAuth» não verifica a resposta do pedido
- Ficheiro: apps/mcp-server/src/remote-auth.spec.ts:60-79 (o `fetch` está em :66-74 sem asserção; a única asserção é :75)
- Área: testes
- Severidade: baixo
- Descrição concreta: o teste só confirma que `get` não foi chamado. Se o servidor respondesse 500 ou fechasse a ligação, o teste passaria na mesma.
- Cenário de falha concreto: uma regressão que devolva 500 antes do transporte MCP passa neste teste.
- Estado: confirmado
- Recomendação: asserir `res.status` (200 ou o código esperado do transporte) e o cabeçalho `www-authenticate` sem `resource_metadata`.

### L06-08 — Entrada `raw` do QR aceita só espaços
- Ficheiro: apps/mcp-server/src/tools.ts:213
- Área: mcp-server
- Severidade: baixo
- Descrição concreta: `z.string().min(1).max(2000)` aceita `"   "`, porque não há `trim()`. A validação fica para a API, que devolve 400, e o cliente vê «formato inválido» em vez de «texto vazio».
- Estado: plausível (efeito limitado: a API recusa e nada é guardado)
- Recomendação: `z.string().trim().min(1).max(2000)`, com teste de entrada só com espaços em erp-client/server spec.

### L06-09 — Asserção fraca: o link «Abrir origem» só exige um href não vazio
- Ficheiro: apps/web/e2e/screens/atencao.spec.ts:191
- Área: E2E
- Severidade: médio
- Descrição concreta: `toHaveAttribute('href', /.+/)` passa para qualquer valor, incluindo `#` ou `/`, e não verifica que a ligação leva à fatura. O teste diz verificar «a ligação à origem», mas só verifica que existe um atributo.
- Cenário de falha concreto: a ligação aponta para `/` (página inicial) e o teste continua verde.
- Estado: confirmado
- Recomendação: clicar no link e verificar o destino (ex.: URL que contém a fatura criada, ou o título da fatura no ecrã de destino).

### L06-10 — Datas da spec calculadas em UTC, mas o sistema conta dias no fuso local
- Ficheiro: apps/web/e2e/screens/atencao.spec.ts:14 (`TODAY` com `toISOString`), :31-35 (`daysFromToday`, UTC), :291 (`dayOfMonth` a partir de `TODAY`)
- Área: E2E
- Severidade: médio
- Descrição concreta: a spec usa `toISOString()` (UTC). O backend (fuso Europe/Lisbon, ver backup.spec.ts:47 no mesmo repositório) calcula «vence em N dias» no fuso local. Entre a meia-noite local e a UTC, a data semeada e a data calculada pelo servidor podem diferir em um dia, e o texto «Vence em 2 dias» e os títulos com data falham de forma intermitente.
- Cenário de falha concreto: às 00:30 em Lisboa no verão (23:30 UTC do dia anterior), o vencimento semeado como `daysFromToday(2)` aparece como «Vence em 1 dia» ou como «Vence em 3 dias».
- Estado: plausível (depende da implementação do servidor, que não li)
- Recomendação: calcular as datas no mesmo fuso que o servidor (`Intl`/`timeZone: 'Europe/Lisbon'`) ou usar uma data fixa injetada, e documentar o fuso no ficheiro.

### L06-11 — Ordem entre testes: «Adiar 7 dias» depende do item criado no teste anterior
- Ficheiro: apps/web/e2e/screens/atencao.spec.ts:216-220 (depende de :196-214); modo serial em :17
- Área: E2E
- Severidade: médio
- Descrição concreta: o teste «Adiar 7 dias» procura «Cartão validade A» sem o semear. Só funciona porque o teste de :196 correu antes, no modo `serial`, e deixou o item na base. Se o de :196 falhar, este falha em cascata, e a causa fica escondida.
- Cenário de falha concreto: correr só o teste de :216 (com `--grep`) dá erro «item não encontrado», sem indicar que a pré-condição falta.
- Estado: confirmado
- Recomendação: cada teste semeia o seu estado (como já fazem os de :233 e :258), ou o teste de :216 usa `seedExpiringBalance` no início.

### L06-12 — Resposta a um grupo: só se verifica o desaparecimento na UI, não a gravação do alerta B
- Ficheiro: apps/web/e2e/screens/atencao.spec.ts:443 (número fixo «2» no nome da checkbox) e :449-450 (asserções só de UI)
- Área: E2E
- Severidade: médio
- Descrição concreta: o teste confirma a resposta do alerta A pelo `answerResponse` (:448), mas para o alerta B só verifica `toHaveCount(0)` no ecrã. Se o ecrã remover o item localmente sem que o servidor o tenha respondido, o teste passa. O número «2» na etiqueta fica fixo e não é ligado ao número real de alertas do grupo.
- Cenário de falha concreto: o servidor não aplica a resposta ao alerta B; a lista é atualizada otimisticamente e o teste continua verde.
- Estado: confirmado (as asserções estão nas linhas indicadas)
- Recomendação: após a resposta, recarregar a página (ou chamar `GET /finance/inbox`) e verificar via API que B tem `status: RESOLVED` com `answer: HIGHER_CONSUMPTION`; ligar o número da checkbox ao número de alertas semeados.

### L06-13 — Porta de fallback diferente da configuração do Playwright
- Ficheiro: apps/web/e2e/screens/atencao.spec.ts:16
- Área: E2E
- Severidade: baixo
- Descrição concreta: `process.env.WEB_PORT ?? 5173` usa 5173, mas playwright.config.ts:11 define `WEB_PORT` por omissão como 5273 e backup.spec.ts:13 usa 5273. O ramo de fallback nunca é usado pela configuração e aponta para outra porta.
- Estado: confirmado
- Recomendação: usar 5273, ou (melhor) não repetir o `test.use` e herdar a `baseURL` do config.

### L06-14 — Permissão de leitura testada só com /auth/me simulado (UI apenas)
- Ficheiro: apps/web/e2e/screens/atencao.spec.ts:264-268 e 370-374
- Área: E2E
- Severidade: baixo
- Descrição concreta: os dois testes de «só leitura» alteram o campo `readOnly` da resposta de /auth/me. Verificam que a UI esconde botões, mas nenhum teste deste ficheiro prova que o servidor recusa a escrita a esse utilizador. O comentário (:259, :367) reconhece que é só UI, mas a spec não tem teste de servidor equivalente no mesmo fluxo.
- Estado: confirmado
- Recomendação: acrescentar, num teste à parte sem mock, uma chamada `PATCH .../resolve` com a sessão de leitura (ou um teste de API) que espere 403.

### L06-15 — Primeiro teste do ecrã só verifica textos visíveis
- Ficheiro: apps/web/e2e/screens/atencao.spec.ts:109-123
- Área: E2E
- Severidade: baixo
- Descrição concreta: o teste «sem itens» confirma apenas a presença de textos e de um botão. Não exerce nenhum comportamento (o botão não é clicado, nenhuma chamada é verificada). É render puro, que a regra do projeto não aceita como verificação de comportamento.
- Estado: confirmado
- Recomendação: acrescentar a este fluxo o clique em «Verificar agora» com a espera da resposta, ou aceitar explicitamente que é um teste de estado vazio e renomear.

### L06-16 — Teste depende de a variável BACKUP_AGENT_URL não estar definida no ambiente
- Ficheiro: apps/web/e2e/screens/backup.spec.ts:7-8 e :51-58
- Área: E2E
- Severidade: baixo
- Descrição concreta: o primeiro teste afirma «não configurado» de forma exata. Se o ambiente de desenvolvimento tiver `BACKUP_AGENT_URL` ou `BACKUP_AGENT_TOKEN` definidos (por exemplo, para testar scripts/), o teste falha por razão alheia à spec. O teste não controla o estado que assume.
- Estado: plausível
- Recomendação: forçar o estado (ex.: o servidor de teste arranca sem essas variáveis, ou a spec simula /backup/status com «não configurado» e assume explicitamente essa origem).

### L06-17 — Contexto do segundo utilizador só é fechado no caminho feliz
- Ficheiro: apps/web/e2e/screens/backup.spec.ts:66
- Área: E2E
- Severidade: baixo
- Descrição concreta: `member.context().close()` está no fim do teste. Se uma asserção anterior falhar (linhas 64-65), o contexto do leitor não é fechado e fica aberto até ao fim da execução.
- Estado: confirmado
- Recomendação: envolver em `try/finally` ou usar `test.afterEach`.

### L06-18 — registerAccount espera só por resposta OK: falha do registo vira timeout sem causa
- Ficheiro: apps/web/e2e/screens/auth.helper.ts:31-34
- Área: E2E
- Severidade: baixo
- Descrição concreta: `waitForResponse((r) => ... && r.ok())` nunca resolve se o registo responder 4xx (por exemplo, email já existente). O teste espera o timeout padrão e falha com «Timeout waiting for response», sem a mensagem da API.
- Estado: plausível (comportamento do Playwright com predicado que não corresponde)
- Recomendação: aceitar qualquer resposta para essa URL e, se não for OK, falhar com o corpo da resposta, como já faz a semeadura em atencao.spec.ts:92.

### L06-19 — Relatório de cobertura: 100% para ficheiro sem instruções e silêncio para tela sem dados
- Ficheiro: apps/web/e2e/coverage-report.mjs:52 (`total === 0 ? 100`), :57 (linha sem dados), :76-78 (impressão) 
- Área: outra (ferramenta de QA)
- Severidade: baixo
- Descrição concreta: `pct` devolve 100 quando não há instruções, o que mascara um ficheiro vazio ou mal instrumentado. Quando uma tela não tem ficheiro bruto, a linha sai como «sem dados» e o script termina com código 0, por isso uma lacuna de cobertura não falha nada.
- Estado: confirmado
- Recomendação: devolver `null` para total 0 e sair com código não zero se alguma tela não tiver dados (ou quando o diretório de brutos não existir, com mensagem clara em vez de exceção de `readdirSync`, linha :36).

---
Contagem: crítico 0; alto 0; médio 6 (L06-01, L06-02, L06-03, L06-09, L06-10, L06-11, L06-12 — são 7); baixo 12.

Correção da contagem final: médio = 7 (L06-01, L06-02, L06-03, L06-09, L06-10, L06-11, L06-12); baixo = 12 (L06-04, L06-05, L06-06, L06-07, L06-08, L06-13, L06-14, L06-15, L06-16, L06-17, L06-18, L06-19). Total 19.

Nota: não foram encontrados achados de segurança críticos nem altos neste lote. As regras de isolamento (token por pedido, sem Prisma, allow-list das projeções, mensagens de erro sem corpo da API, auditoria sem valores) estão implementadas e testadas. Descartado: `download.ts` garante que `files[0]` está dentro do diretório de trabalho (download.ts:82-87), por isso o `rm` recursivo de instagram server.ts:122-123 não apaga nada alheio.


### Lote 07 — achados do subagente


Leitura integral dos 12 ficheiros da lista. Caminhos relativos a `scratchpad/wt-main`. Nenhum teste foi executado.
Verificações pontuais feitas por grep: `apps/web/e2e/playwright.config.ts` (workers: 1, por isso não há paralelismo entre ficheiros), `auth.helper.ts` (registerAccount:21, loginAs:40), `seed.helper.ts` (findCategoryId:23, TODAY:8), `shared/cursor-page.ts` (PAGE_MAX 200, por isso `limit=200` em cambio.spec.ts:246 é válido), `ContractsPage.tsx` (histórico em `<li>`, por isso o `not.toContainText` de contratos.spec.ts:204 não é vácuo), `CardTools.tsx` (existe «Registar devolução», por isso cartoes.spec.ts:154 não é vácuo).

### L07-01 — Espera fixa de 1,1 s num teste de conflito
- Ficheiro: apps/web/e2e/screens/contas.spec.ts:242
- Área: testes
- Severidade: médio
- Descrição: `await page.waitForTimeout(1100);` para ultrapassar a tolerância de 1 s do servidor. Viola a regra de esperas fixas e torna o teste dependente do tempo.
- Cenário de falha: em máquina lenta ou com a tolerância alterada, o teste passa ou falha sem relação com o comportamento testado (flaky).
- Estado: confirmado (linha 242 lida).
- Recomendação: esperar por condição observável (por exemplo, ler a conta via API até `updatedAt` mudar) em vez de tempo fixo.

### L07-02 — Ficheiro inteiro depende de estado criado pelo primeiro teste
- Ficheiro: apps/web/e2e/screens/dashboard-filtros.spec.ts:96 (também 115, 130, 146, 173-174)
- Área: testes
- Severidade: médio
- Descrição: o teste do filtro de categoria espera 250,00 € de despesas, a suspensão de mês espera 1 300,00 €, a evolução espera 1 050,00 €, etc. Esses valores só existem porque o primeiro teste (linhas 59-69) criou os movimentos. O cabeçalho diz que "os movimentos são o ponto de partida", mas são criados dentro de um teste, não num setup. Além disso, `accountReady` (linha 30) é estado mutável de módulo.
- Cenário de falha: se o primeiro teste falhar a meio (por exemplo, em `createAccount`), todos os seguintes falham com asserções de valores que nunca foram criados, o que dificulta o diagnóstico. Correr um teste isolado com `--grep` também falha nos valores.
- Estado: confirmado (linhas 96, 115, 130, 146, 173-174 lidas).
- Recomendação: mover a criação dos movimentos para um `beforeAll` ou helper único e tornar cada teste autossuficiente, ou aceitar a ordem e documentar que a suite é sequencial.

### L07-03 — Teste de filtro de projeção não consegue falhar
- Ficheiro: apps/web/e2e/screens/calendario.spec.ts:209-226
- Área: testes
- Severidade: alto
- Descrição: o nome diz "a projeção ... segue a conta escolhida no filtro", mas a asserção de 217 e a de 225 são exatamente a mesma (`Sem compromissos nos próximos 12 meses para estes filtros.`). O teste só verifica um pedido com `accountId=` (linhas 220-223) e que o texto vazio continua visível. Se o filtro fosse ignorado, o texto vazio continuaria igual.
- Cenário de falha: a projeção deixa de respeitar a conta escolhida, e o teste continua verde.
- Estado: confirmado (linhas 217 e 225 lidas).
- Recomendação: criar um compromisso (fatura ou evento com valor) numa conta e noutra, e verificar que o filtro mostra só o da conta escolhida. Ou verificar o conteúdo da resposta.

### L07-04 — Teste de «Terminar a série» não verifica o que o título promete
- Ficheiro: apps/web/e2e/screens/calendario.spec.ts:166-184
- Área: testes
- Severidade: médio
- Descrição: o título diz "termina a série sem apagar o passado", mas a única asserção final é que o diálogo de edição fecha (linha 183). Não se verifica que a série deixou de ocorrer depois da data de fim nem que as ocorrências passadas continuam.
- Cenário de falha: o botão «Terminar a série» apaga a série inteira (ou não a termina), e o teste continua verde.
- Estado: confirmado (linhas 179-183 lidas).
- Recomendação: após terminar, verificar no calendário que o mês seguinte não mostra o evento e que o mês anterior o continua a mostrar.

### L07-05 — «Descartar alterações» não verifica que a taxa não foi registada
- Ficheiro: apps/web/e2e/screens/cambio.spec.ts:177-185
- Área: testes
- Severidade: médio
- Descrição: o título diz "sai sem registar a taxa", mas o teste só verifica que o ecrã do dashboard aparece (linha 184). Não há verificação de pedido POST nem de linha na tabela.
- Cenário de falha: se o descarte chamar a API (ou guardar a taxa ao sair), o teste continua verde.
- Estado: confirmado (linhas 177-184 lidas).
- Recomendação: ir a Câmbio e verificar que a taxa 0,190 não aparece na tabela, ou vigiar a resposta POST e assegurar que não ocorre.

### L07-06 — Teste de «vê-a na tabela» só verifica a fonte
- Ficheiro: apps/web/e2e/screens/cambio.spec.ts:40-56
- Área: testes
- Severidade: baixo
- Descrição: o teste regista a taxa 0,165 com data de hoje e só verifica a célula «Fonte sintética» (linha 54). A taxa e a data não são verificadas nesta spec (a taxa é verificada noutro teste, linha 133).
- Cenário de falha: a tabela mostra a fonte mas com taxa ou data erradas, e o teste passa.
- Estado: confirmado.
- Recomendação: acrescentar à asserção da linha da tabela a taxa (`0,165`) e a data.

### L07-07 — `rowOf` por substring não consegue detetar a gravação da versão local em conflito
- Ficheiro: apps/web/e2e/screens/contas.spec.ts:255 (helper em 67-69)
- Área: testes
- Severidade: médio
- Descrição: `rowOf` usa `filter({ hasText: name })`, que é correspondência por substring. A linha 255 verifica `rowOf(page, 'Conta em conflito')`, que também coincidiria com «Conta em conflito, versão local». O teste pretende provar que o 409 impediu gravar a versão local, mas essa asserção não o distingue.
- Cenário de falha: o servidor (ou o ecrã) grava a alteração local apesar do 409; a linha passa a «Conta em conflito, versão local», e o teste continua verde.
- Estado: confirmado (linhas 67-69 e 255 lidas).
- Recomendação: verificar o nome exato (`exact: true` na célula) ou confirmar via API que o nome guardado é o original.

### L07-08 — «mostra o saldo previsto» só verifica a palavra «previsto»
- Ficheiro: apps/web/e2e/screens/contas.spec.ts:333-339
- Área: testes
- Severidade: médio
- Descrição: o título fala do saldo previsto, mas a asserção só procura o texto `previsto` na linha (linha 338). O valor previsto (0,00 − 12,50 = −12,50 €) não é verificado.
- Cenário de falha: a linha mostra «previsto» com um saldo errado (por exemplo, sem o movimento futuro), e o teste passa.
- Estado: confirmado (linha 338 lida).
- Recomendação: asserir o valor previsto, por exemplo `toContainText(/-?12,50\s*€/)` com a ancoragem adequada.

### L07-09 — Fechar e reabrir registo só se verifica no ecrã, sem persistência nem efeito real
- Ficheiro: apps/web/e2e/screens/configuracoes-utilizadores.spec.ts:43-50
- Área: E2E
- Severidade: médio
- Descrição: o teste clica em «Fechar o registo» e «Abrir o registo» e confirma apenas o texto «Fechado»/«Aberto». Não recarrega a página nem consulta `/instance` para confirmar que o estado ficou guardado. Também não tenta criar uma conta com o registo fechado, pelo que a frase «Ninguém consegue criar uma conta nova» não é testada.
- Cenário de falha: o botão atualiza só o estado local e não grava no servidor; o teste continua verde. Ou o servidor continua a aceitar registos com o registo fechado.
- Estado: confirmado (linhas 43-50 lidas).
- Recomendação: após fechar, recarregar e confirmar «Fechado»; e tentar o registo de um utilizador novo através da API, esperando recusa.

### L07-10 — Teste do formulário de contrato é quase só de ecrã e o nome promete um cálculo de data que não é verificado
- Ficheiro: apps/web/e2e/screens/contracts.spec.ts:27-80 (nome em 27; asserções em 52-79)
- Área: E2E
- Severidade: médio
- Descrição: o teste verifica labels visíveis (52-58), o estado de campos desativados e a presença de textos de ajuda (62-79). O nome diz "a fidelização calcula a data", mas o cálculo só ocorre ao guardar e o teste nunca guarda nem verifica uma data calculada.
- Cenário de falha: a data de fim da fidelização é calculada errado ao guardar (por exemplo, 11 meses em vez de 12), e o teste continua verde.
- Estado: confirmado (linhas 27, 52-79 lidas).
- Recomendação: preencher início e fidelização de 12 meses, guardar, reabrir e verificar a data de fim calculada. Ou renomear o teste para o que de facto verifica.

### L07-11 — Histórico de preços: a data introduzida não é verificada
- Ficheiro: apps/web/e2e/screens/contracts.spec.ts:114-137 (asserções 133-134)
- Área: testes
- Severidade: baixo
- Descrição: o título diz "o histórico de preços regista-a [a data]". A asserção final só verifica o texto `Preços por data de início (2)` e `Histórico de alterações (` com `exact: false`. A data `isoDays(1)` (linha 125) nunca é comparada com nada.
- Cenário de falha: a data guardada é outra (por exemplo, a de hoje), e o teste passa.
- Estado: confirmado.
- Recomendação: verificar que a entrada de preço mostra a data preenchida.

### L07-12 — «fora do saldo» não é verificado
- Ficheiro: apps/web/e2e/screens/dashboard.spec.ts:154-165
- Área: testes
- Severidade: médio
- Descrição: o título diz "entra no dashboard fora do saldo", mas o teste só verifica o valor de 80,00 € no cartão (linha 161) e o link «Não incluído no saldo» (linha 163). Não compara o «Saldo total» antes e depois de existir o cartão.
- Cenário de falha: o cartão alimentação passa a contar no saldo total e o teste continua verde.
- Estado: confirmado (linhas 154-165 lidas).
- Recomendação: ler o «Saldo total» antes de criar o cartão e confirmar que se mantém depois.

### L07-13 — «aparece nas faturas» verifica só a mudança do rótulo do botão
- Ficheiro: apps/web/e2e/screens/cartoes.spec.ts:67-81 (asserções 79-80)
- Área: E2E
- Severidade: médio
- Descrição: o título diz que a compra "aparece nas faturas", mas o teste só clica em «Ver faturas» e confirma que o botão passou a «Fechar faturas» (linha 80). Não verifica que a compra de 50,00 € aparece na fatura.
- Cenário de falha: a fatura aparece vazia ou sem a compra, e o teste continua verde.
- Estado: confirmado (linhas 79-80 lidas).
- Recomendação: verificar na fatura aberta a linha «Compra sintética no cartão» com 50,00 €.

### L07-14 — Escolha do cartão por posição, não por nome
- Ficheiro: apps/web/e2e/screens/cartoes.spec.ts:70-72
- Área: testes
- Severidade: baixo
- Descrição: `const [card] = cards` usa o primeiro cartão da lista da API, em vez de procurar `CARD`. Depende de ser o único cartão do agregado.
- Cenário de falha: se outro teste do ficheiro criar um cartão antes, a compra vai para o cartão errado e as asserções que se seguem falham de forma pouco clara.
- Estado: confirmado.
- Recomendação: procurar o cartão pelo nome `CARD` na resposta.

### L07-15 — Expressões regulares sem âncora que aceitam valores diferentes
- Ficheiro: apps/web/e2e/screens/cartoes.spec.ts:60; apps/web/e2e/screens/beneficios.spec.ts:117 e 134; apps/web/e2e/screens/dashboard-filtros.spec.ts:174
- Área: testes
- Severidade: baixo
- Descrição: `/0,00\s*€/` (cartoes:60) também casa com «10,00 €» ou «100,00 €». `/120,00/` (beneficios:117) casa com «1 120,00». `/35,00/` (beneficios:134) casa com «135,00». `/40,00/` (dashboard-filtros:174) casa com «1 040,00». Os valores são pouco prováveis neste conjunto de dados, mas a asserção fica mais fraca do que parece.
- Cenário de falha: o cálculo produz 135,00 em vez de 35,00 e a asserção continua verde.
- Estado: confirmado (regexes lidas).
- Recomendação: ancorar com `^` e `\s` ou comparar o texto exato da célula.

### L07-16 — Seletores posicionais `.last()` / `.first()` em botões de formulário
- Ficheiro: apps/web/e2e/screens/beneficios.spec.ts:132, 211, 248, 265; apps/web/e2e/screens/dashboard.spec.ts:149
- Área: E2E
- Severidade: baixo
- Descrição: o botão «Registar compra» (e «Registar carregamento») existe duas vezes (o que abre o formulário e o que submete); os testes usam `.last()` para o submeter. Em dashboard.spec.ts:149 o `.first()` esconde uma eventual duplicação do valor 120,00 €.
- Cenário de falha: um botão extra é acrescentado acima do formulário (por exemplo, num cabeçalho) e os testes clicam no sítio errado, com falhas difíceis de ler.
- Estado: confirmado.
- Recomendação: usar `data-testid` ou um `form` com nome acessível (`getByRole('form', { name })`) para o botão de submissão.

### L07-17 — Nenhuma spec verifica isolamento entre households
- Ficheiro: apps/web/e2e/screens/beneficios.spec.ts:15 (ACCOUNT); o mesmo padrão em calendario.spec.ts:15, cambio.spec.ts:14, cartoes.spec.ts:15, conciliacao.spec.ts:13, configuracoes-utilizadores.spec.ts:11, contas.spec.ts:16, contracts.spec.ts:14, contratos.spec.ts:14, dashboard-filtros.spec.ts:19, dashboard.spec.ts:16
- Área: testes
- Severidade: médio
- Descrição: as 12 specs leem dados financeiros e familiares do agregado. Nenhuma cria um segundo agregado para verificar que os dados não aparecem. A única verificação de acesso (contas.spec.ts:341-366) é um leitor do mesmo agregado. O AGENTS.md exige testes negativos de isolamento em código que lê dados privados. Pode estar coberto nos testes de API, o que não verifiquei neste lote.
- Cenário de falha: uma regressão no filtro por `household_id` no ecrã de contas ou de cartões mostra dados de outro agregado e nenhuma spec falha.
- Estado: confirmado para os ficheiros do lote (ausência verificada na leitura integral). Âmbito da cobertura em outros testes: plausível, não verificado.
- Recomendação: acrescentar pelo menos um teste por área (contas, cartões, dashboard) com um segundo agregado, ou confirmar que a cobertura existe nos testes de API e referi-la no cabeçalho da spec.

### L07-18 — Registo e login repetidos à mão em vez dos helpers existentes
- Ficheiro: apps/web/e2e/screens/conciliacao.spec.ts:24-36 e 47-54; apps/web/e2e/screens/configuracoes-utilizadores.spec.ts:22-34 e 53-60; apps/web/e2e/screens/contracts.spec.ts:27-38
- Área: helpers
- Severidade: baixo
- Descrição: os três ficheiros reescrevem à mão o fluxo de «Criar a sua casa» e de login, que `registerAccount` (auth.helper.ts:21) e `loginAs` (auth.helper.ts:40) já fazem. Qualquer mudança de texto ou de fluxo tem de ser feita em quatro sítios.
- Cenário de falha: o copy do botão muda e só um dos sítios é corrigido; o teste falha numa spec e passa noutra.
- Estado: confirmado.
- Recomendação: usar `registerAccount` e `loginAs`.

### L07-19 — Boilerplate repetido e sobreposição de âmbito entre dois ficheiros de Contratos
- Ficheiro: apps/web/e2e/screens/contracts.spec.ts:1-25 e apps/web/e2e/screens/contratos.spec.ts:1-25; configuração em apps/web/e2e/screens/dashboard-filtros.spec.ts:16
- Área: outra
- Severidade: baixo
- Descrição: os dois ficheiros cobrem o ecrã Contratos (formulário/condições em `contracts.spec.ts`, fornecedores e histórico em `contratos.spec.ts`), com o mesmo `test.use`, `ACCOUNT` e `beforeAll` de reset em todos os 12 ficheiros. O nome `contracts.spec.ts` está em inglês enquanto os outros estão em português. `dashboard-filtros.spec.ts:16` usa a porta por omissão 5273 e os restantes 5173, sem explicação no ficheiro.
- Cenário de falha: a porta por omissão de um ficheiro não corresponde ao servidor levantado para a suite e o ficheiro falha sozinho.
- Estado: confirmado.
- Recomendação: um único fixture com `test.use` e `ACCOUNT`, uniformizar a porta ou documentar a exceção, e juntar ou renomear os dois ficheiros de Contratos.

### L07-20 — Dependência de ordem dentro dos ficheiros (padrão sistemático)
- Ficheiro: apps/web/e2e/screens/calendario.spec.ts:83-95 (depende de EVENT criado em 60-66); apps/web/e2e/screens/cambio.spec.ts:99 (depende de «Fonte sintética», linha 49); apps/web/e2e/screens/conciliacao.spec.ts:102 e 110 (depende do par criado em 69-97; asserção global de lista vazia); apps/web/e2e/screens/cartoes.spec.ts:111-137 (depende de CARD, linha 22); apps/web/e2e/screens/contracts.spec.ts:117 (depende do contrato criado em 88-112)
- Área: testes
- Severidade: médio
- Descrição: todos os ficheiros usam `mode: 'serial'`, e os testes seguintes assumem os dados criados pelos anteriores. Sem um teste anterior bem-sucedido, os seguintes falham por dados em falta, não pelo comportamento testado. Os testes não são autossuficientes, ao contrário do que sugere o comentário de contas.spec.ts:11.
- Cenário de falha: `--grep` num único teste, ou falha do primeiro teste a meio, dá falsos negativos em cadeia.
- Estado: confirmado (ligações lidas nas linhas indicadas).
- Recomendação: criar os dados de cada teste no próprio teste (via API, como já se faz em outros), ou documentar explicitamente a cadeia no cabeçalho do ficheiro.

### L07-21 — Asserção condicional sobre o estado do histórico
- Ficheiro: apps/web/e2e/screens/contratos.spec.ts:199-200 e 222-223
- Área: testes
- Severidade: baixo
- Descrição: `if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();` faz o teste comportar-se de forma diferente conforme o estado do histórico depois de guardar. Não é uma asserção vazia, mas o caminho executado depende do estado, em vez de ser fixo.
- Cenário de falha: o histórico passa a abrir-se sozinho após guardar; o clique é então feito de novo e fecha-o, e a verificação seguinte falha sem causa aparente.
- Estado: confirmado.
- Recomendação: sempre clicar ou sempre verificar o estado esperado, sem ramo condicional.

### L07-22 — Seletores CSS frágeis em vez de atributos de teste
- Ficheiro: apps/web/e2e/screens/calendario.spec.ts:86 (`#month-title`), 126, 129-131 (`td:has(time[datetime=...])`); apps/web/e2e/screens/configuracoes-utilizadores.spec.ts:37 (`.page-header h1`); apps/web/e2e/screens/cartoes.spec.ts:30 (`section.card`)
- Área: E2E
- Severidade: baixo
- Descrição: os testes dependem da estrutura HTML e de classes CSS. Não verifiquei se existem `data-testid` nestes componentes, por isso o achado é plausível e não confirmado quanto à existência de alternativa.
- Cenário de falha: uma alteração de markup ou de classe (sem mudança de comportamento) quebra os testes.
- Estado: plausível.
- Recomendação: usar `data-testid` ou papéis ARIA onde existirem.

### L07-23 — Datas calculadas em UTC ou com mistura de horas locais e UTC
- Ficheiro: apps/web/e2e/screens/cambio.spec.ts:21 e 84; apps/web/e2e/screens/contas.spec.ts:29-30; apps/web/e2e/screens/contracts.spec.ts:82-86 (`setDate` local seguido de `toISOString`)
- Área: testes
- Severidade: baixo
- Descrição: a data de hoje é calculada com `toISOString()` (UTC) e comparada com o valor por omissão do ecrã, que usa data local. Em fusos UTC+ à noite, as duas datas diferem. `isoDays` (contracts.spec.ts:82-86) mistura `setDate` (local) com `toISOString` (UTC), o que pode deslocar o dia.
- Cenário de falha: a execução às 00:30 em Lisboa no verão, ou num fuso a leste, produz uma data de referência de ontem, e a asserção `toHaveValue(TODAY)` falha.
- Estado: plausível (depende do fuso do ambiente e da implementação do ecrã, que não verifiquei).
- Recomendação: usar a mesma função de data local que o ecrã, ou fixar o fuso da suite (`timezoneId` no Playwright).

### L07-24 — Validade do vale calculada com o ano seguinte, falha em 29 de fevereiro
- Ficheiro: apps/web/e2e/screens/beneficios.spec.ts:360
- Área: testes
- Severidade: baixo
- Descrição: `validUntil` é `${ano+1}${today.slice(4)}`. Num dia 29 de fevereiro de um ano bissexto, o ano seguinte não tem 29 de fevereiro e a data é inválida.
- Cenário de falha: o teste é executado a 29 de fevereiro de 2028, `validUntil` fica 2029-02-29, a API responde 400, e o teste falha por uma data inválida.
- Estado: confirmado na construção da data (linha 360 lida). Ocorrência: plausível, apenas em 29 de fevereiro.
- Recomendação: calcular `validUntil` com `Date` (adicionar 365 dias ou usar `setUTCFullYear` com ajuste).

### L07-25 — Chamadas de preparação sem verificação de resposta
- Ficheiro: apps/web/e2e/screens/contracts.spec.ts:90 e 160 (POST de fornecedor); apps/web/e2e/screens/beneficios.spec.ts:366-369 (conta de destino, sem `ok()`); apps/web/e2e/screens/contratos.spec.ts:122-125 (PATCH em ciclo, sem verificação)
- Área: testes
- Severidade: baixo
- Descrição: estas chamadas de estado inicial não confirmam o sucesso. Se falharem, o erro aparece depois, na UI, longe da causa, e nos casos de `contratos.spec.ts:122-125` a condição de «Novo contrato» desativado pode não se verificar pela razão certa.
- Cenário de falha: o POST do fornecedor falha (por exemplo, por validação), e o teste falha na linha seguinte com «Novo contrato» desativado, sem indicação do pedido.
- Estado: confirmado.
- Recomendação: `expect(response.ok()).toBeTruthy()` com mensagem, como fazem outras chamadas do mesmo ficheiro.

### L07-26 — Código duplicado em vez de `findCategoryId` e `seedExpense`
- Ficheiro: apps/web/e2e/screens/beneficios.spec.ts:197-199 (procura de categoria «Supermercado» em `/categories/flat`); apps/web/e2e/screens/contas.spec.ts:47-53 (procura da primeira despesa à mão)
- Área: helpers
- Severidade: baixo
- Descrição: `findCategoryId` (seed.helper.ts:23) já faz esta procura e é usado noutros testes do mesmo ficheiro (beneficios.spec.ts:236). A lógica repete-se à mão.
- Cenário de falha: a API de categorias muda (por exemplo, o campo `name`), e só alguns testes são corrigidos.
- Estado: confirmado.
- Recomendação: usar `findCategoryId`.

### L07-27 — Valor de retorno e helper sem uso
- Ficheiro: apps/web/e2e/screens/contratos.spec.ts:27-32 (`seedProvider` devolve o id, chamadas em 87, 104, 126, 162, 181 não usam o valor)
- Área: helpers
- Severidade: baixo
- Descrição: `seedProvider` devolve o `id` mas nenhum chamador o usa. Pequeno código morto.
- Cenário de falha: não aplicável.
- Estado: confirmado.
- Recomendação: retornar `Promise<void>` ou usar o id onde faça sentido.

### L07-28 — Comentários desatualizados ou que contradizem o código
- Ficheiro: apps/web/e2e/screens/contracts.spec.ts:9 («Not run yet: the owner runs the whole Playwright suite at the end of the work.»); apps/web/e2e/screens/contas.spec.ts:11 («so the tests do not depend on each other») contradito por 341-342 («earlier tests of this file registered it»); apps/web/e2e/screens/calendario.spec.ts:188 («Its own event: the series of the previous test is already ended») descreve uma dependência de ordem
- Área: outra
- Severidade: baixo
- Descrição: o comentário de contracts.spec.ts:9 é uma nota de processo que não descreve o teste e fica falsa quando a suite é corrida. O de contas.spec.ts:11 afirma independência que o próprio ficheiro não tem.
- Cenário de falha: quem lê o ficheiro acredita que um teste pode correr isolado, e não é verdade.
- Estado: confirmado.
- Recomendação: remover a nota de processo e corrigir o cabeçalho de contas.spec.ts.

### L07-29 — Ecrãs de leitura: só a UI é verificada, sem recusa do servidor
- Ficheiro: apps/web/e2e/screens/beneficios.spec.ts:160-180; apps/web/e2e/screens/cambio.spec.ts:214-230; apps/web/e2e/screens/cartoes.spec.ts:139-156; apps/web/e2e/screens/calendario.spec.ts:186-207; apps/web/e2e/screens/contratos.spec.ts:159-177 (e contracts.spec.ts sem teste de leitura)
- Área: testes
- Severidade: baixo
- Descrição: estes testes trocam só a flag `readOnly` de `/auth/me` e verificam a UI, o que é documentado no próprio comentário (ADR-0020). Só `contas.spec.ts:357-365` verifica a recusa do servidor (403). A UI pode esconder o botão e o servidor aceitar a escrita, e estes testes não o detetam.
- Cenário de falha: o endpoint de criação de cartão deixa de verificar o papel de leitor; os testes de UI continuam verdes.
- Estado: confirmado.
- Recomendação: em cada ecrã de leitura, acrescentar a tentativa de escrita pela API de um leitor com 403, como em contas.spec.ts:357.

### L07-30 — Cancelar o emparelhamento não verifica que nenhum pedido foi enviado
- Ficheiro: apps/web/e2e/screens/conciliacao.spec.ts:69-97 (asserções 90-96)
- Área: testes
- Severidade: baixo
- Descrição: o título diz "cancelar não liga nada". O teste confirma que o aviso aparece e desaparece e que o botão «Confirmar» continua visível, mas não verifica que não houve pedido `POST .../transfers/pair`.
- Cenário de falha: o cancelar envia o pedido e o servidor liga os dois movimentos; a lista só se atualiza depois, e o teste pode passar se o botão ainda estiver visível no instante da verificação.
- Estado: plausível.
- Recomendação: vigiar a rede durante o cancelar e assegurar que não há POST, ou verificar na lista que os dois movimentos continuam por emparelhar.

### L07-31 — Emparelhamento em moedas diferentes só verifica a saída da lista
- Ficheiro: apps/web/e2e/screens/conciliacao.spec.ts:139-175 (asserção final 174)
- Área: testes
- Severidade: médio
- Descrição: o teste confirma que a proposta aparece com a taxa registada (linha 167) e, depois de emparelhar, só verifica que o texto «Saída em câmbio sintética» deixou de aparecer (linha 174). Não verifica que o emparelhamento foi criado nem com que valores ou taxa implícita. A ausência do texto também acontece se a saída for apagada ou se a lista falhar.
- Cenário de falha: o emparelhamento apaga a saída em vez de a ligar à entrada; o teste passa.
- Estado: confirmado (linha 174 lida). Ocorrência da falha: plausível.
- Recomendação: após emparelhar, verificar via API ou via UI que existe uma transferência com as duas transações e os montantes corretos.

### L07-32 — Teste de «Editar» e «Estornar» usa o primeiro botão da página
- Ficheiro: apps/web/e2e/screens/beneficios.spec.ts:292, 299, 320
- Área: testes
- Severidade: baixo
- Descrição: `getByRole('button', { name: 'Estornar' }).first()` e a verificação `getByText('Estorno', { exact: true }).first()` (linha 299) não ligam o botão ou o texto ao cartão em causa. A asserção do saldo (300) cobre o caso, mas a de 299 é fraca sozinha.
- Cenário de falha: num cartão com mais de um movimento, o primeiro «Estornar» pode não ser o pretendido.
- Estado: plausível.
- Recomendação: restringir a procura à linha da compra (`getByRole('row').filter({ hasText: 'Compra a estornar' })`).

### L07-33 — Primeiro teste de Calendário só confirma que o botão existe
- Ficheiro: apps/web/e2e/screens/calendario.spec.ts:53-66
- Área: testes
- Severidade: baixo
- Descrição: depois de criar o evento, a asserção (linha 66) confirma só que um botão com o nome do evento existe. Não confirma que o evento aparece no dia escolhido (a data é preenchida na linha 61, mas não é verificada).
- Cenário de falha: o evento é gravado com outra data e o teste continua verde.
- Estado: confirmado.
- Recomendação: verificar a célula do dia com `time[datetime=TODAY_ISO]`, como fazem os testes seguintes.


### Lote 08 — achados do subagente


Código revisto: worktree `scratchpad/wt-main`, commit origin/main 8c52a256. Revisão só de leitura. Nenhum teste foi executado.
Caminhos relativos a `apps/web/e2e/` salvo indicação.

### L08-01 — Teste de palavra-passe errada valida um erro simulado, não o do servidor
- Ficheiro: screens/login.spec.ts:41
- Área: E2E
- Severidade: médio
- Descrição concreta: o teste intercepta `**/api/v1/auth/login` com 401 e um `detail` inventado («Falha fictícia de credenciais.») e só depois verifica que esse texto aparece (linhas 56). O comportamento real do servidor com palavra-passe errada não é verificado aqui. Só o perfil.spec.ts:127 confirma a mensagem real («Credenciais inválidas.»).
- Cenário de falha: o servidor passa a responder 401 com outra mensagem ou sem `detail`; este teste continua verde porque o stub não muda.
- Estado: confirmado
- Recomendação: deixar o login real com a palavra-passe errada e assertar a mensagem real; manter o stub só se o objetivo for testar a apresentação de erro, e então renomear o teste.

### L08-02 — «O painel reflete a conta» não verifica nenhum valor
- Ficheiro: screens/jornada.spec.ts:56
- Área: testes
- Severidade: alto
- Descrição concreta: o passo 4 diz «o painel reflete a conta», mas só verifica `getByText('Saldo total')` (linha 57). O rótulo está sempre no ecrã, independentemente do saldo. O saldo esperado (1000,00 − 12,50 = 987,50 €, ou o que a conta tiver) não é verificado.
- Cenário de falha: o painel mostra saldo 0,00 ou não calcula a receita e o teste passa.
- Estado: confirmado
- Recomendação: assertar o valor do saldo total com o montante esperado, em formato de moeda, em vez de só o rótulo.

### L08-03 — Relatório mensal com despesa: o título promete o total, a asserção não o verifica
- Ficheiro: screens/relatorio.spec.ts:58
- Área: testes
- Severidade: alto
- Descrição concreta: o título é «com uma despesa registada, o relatório mostra as categorias e o total». A despesa é de 12,50 € (linha 79), mas as asserções (linhas 85-89) só verificam que os títulos «Totais por moeda» e «Despesas por categoria» existem e que não aparece «Sem movimentos». Nenhum valor (12,50 €) é verificado. Também não se verifica que a categoria escolhida aparece.
- Cenário de falha: o relatório soma 0,00 €, ou atribui a despesa à categoria errada, e o teste passa.
- Estado: confirmado
- Recomendação: assertar 12,50 € no total da moeda e na linha da categoria escolhida (categoria escolhida por nome, não «a primeira EXPENSE com parentId»).

### L08-04 — Isolamento entre households ausente em specs que leem dados privados
- Ficheiro: screens/documentos.spec.ts:57 (também familia.spec.ts:26, importar.spec.ts:31, investimentos.spec.ts:26, orcamento.spec.ts:37, recorrencias.spec.ts:53, relatorio.spec.ts:23, relatorio-anual.spec.ts:26, servicos.spec.ts:57, regras.spec.ts:24, perfil.spec.ts:24)
- Área: E2E
- Severidade: alto
- Descrição concreta: a regra do projeto exige teste negativo de isolamento entre households em código que lê dados privados. Só screens/jornada.spec.ts:69-80 tem essa verificação, e só para transações. Documentos por rever (faturas e QR fiscais), familia (pessoas e convites), investimentos, orçamentos, recorrências, relatórios e serviços lêem dados privados sem outro household a confirmar que não os vê. Documentos e reset-password.spec.ts (convite e recuperação de palavra-passe de um membro) são os casos mais sensíveis.
- Cenário de falha: uma regressão que deixe um household ler os documentos ou as faturas de outro passa em todas estas specs.
- Estado: confirmado (ausência verificada na leitura integral das specs)
- Recomendação: um teste negativo por área de dados, no mesmo padrão de jornada.spec.ts:69-80, pelo menos para documentos, familia, servicos e investimentos.

### L08-05 — Specs do modo «só leitura» olham só para a UI com um stub de /auth/me
- Ficheiro: screens/investimentos.spec.ts:43 (também orcamento.spec.ts:154, perfil.spec.ts:55, recorrencias.spec.ts:209, regras.spec.ts:57, servicos.spec.ts:209)
- Área: E2E
- Severidade: médio
- Descrição concreta: o mesmo bloco de 8 linhas intercepta `/api/v1/auth/me` e troca `readOnly` para true. Depois só se verifica que os botões de escrita não aparecem (look-only). Nenhuma spec deste lote tenta uma escrita em modo só de leitura e vê o servidor recusar. O comentário «the server still refuses writes (ADR-0020)» é verdade para o servidor, mas nenhum teste o verifica. A duplicação do bloco também não está num helper.
- Cenário de falha: o botão deixa de estar escondido por um bug de permissão do ecrã, ou o servidor deixa de recusar a escrita; nenhum destes testes deteta a segunda situação.
- Estado: confirmado
- Recomendação: extrair o stub para um helper; acrescentar pelo menos um teste em que a chamada de escrita feita por API com a sessão só de leitura é recusada.

### L08-06 — forms.spec.ts é inteiramente look-only
- Ficheiro: screens/forms.spec.ts:54
- Área: E2E
- Severidade: médio
- Descrição concreta: os dois testes só verificam que labels, placeholders e botões estão visíveis e que os selects começam vazios (linhas 57-87). Nenhum formulário é preenchido e enviado. A linha 68 (`Resultado incerto` com `toHaveCount(0)`) é uma negativa que não pode falhar num formulário novo, porque esse estado só existe depois de um 409 que o ficheiro declara não cobrir. O próprio cabeçalho (linha 9) diz «Not run yet».
- Cenário de falha: o formulário grava valores trocados, ou o campo «Pago com» não envia o id; estes testes passam.
- Estado: confirmado
- Recomendação: acrescentar um teste que preencha a despesa e a receita, guarde e verifique a linha na lista; a negativa da linha 68 pode sair.

### L08-07 — Teste do logótipo é look-only
- Ficheiro: screens/login.spec.ts:70
- Área: E2E
- Severidade: baixo
- Descrição concreta: o teste só verifica `getByRole('img', { name: 'Home ERP' })` visível (linha 72). Não tem outro comportamento.
- Estado: confirmado
- Recomendação: remover ou juntar a outro teste da página de entrada.

### L08-08 — Matcher de resposta de «Reativar» demasiado largo
- Ficheiro: screens/familia.spec.ts:89
- Área: testes
- Severidade: médio
- Descrição concreta: `waitForResponse((r) => /\/api\/v1/.test(r.url()) && PATCH && ok)` aceita qualquer PATCH da API. Os passos de edição (linha 77) e de arquivar (linha 84) usam `/api/v1/people/[^/]+$`. Neste passo a espera pode resolver com outra resposta PATCH.
- Cenário de falha: a reativação falha no servidor, mas um PATCH de outro pedido em curso resolve a espera e a asserção seguinte (linha 93, `toHaveCount(0)` de «Arquivada») passa.
- Estado: confirmado
- Recomendação: usar o mesmo matcher de `/api/v1/people/<id>` dos passos anteriores.

### L08-09 — Recuperação de palavra-passe: dependência de estado entre testes e contextos não fechados em falha
- Ficheiro: screens/reset-password.spec.ts:115
- Área: testes
- Severidade: baixo
- Descrição concreta: o segundo teste depende de `recoveryLink`, variável de módulo preenchida pelo primeiro teste (linha 32, 75 e 116). Se o primeiro falhar antes de criar a ligação, o segundo falha com mensagem de dependência, não com a causa. Além disso, `memberSession.context()` e `member.context()` só são fechados no caminho feliz (linhas 111-112) e o contexto `again` só no fim (linha 124); uma falha deixa contextos abertos.
- Estado: confirmado
- Recomendação: fechar contextos em `try/finally` (ou `test.afterEach`); aceitar a dependência explicitamente com `test.skip` quando `recoveryLink` estiver vazio.

### L08-10 — Asserção de «nada importado» sem contagem de pedidos (validação de formulário)
- Ficheiro: screens/recorrencias.spec.ts:93
- Área: testes
- Severidade: médio
- Descrição concreta: o teste «não é enviado sem nome nem com dia fora de 1 a 31» só verifica que o título «Nova recorrência» continua visível (linhas 100, 105). Não conta os POST para `/api/v1/finance/recurring` nem verifica a validade do campo «Dia do mês» (`validity.valid`). A linha 98 preenche 40 sem asserção de validade. Um erro do servidor ou qualquer outro motivo mantém o formulário aberto e o teste passa.
- Cenário de falha: o formulário envia a recorrência com dia 40 (ou sem nome) e o servidor a cria; o título continua visível depois do envio se o ecrã não fechar no erro, e o teste passa.
- Estado: confirmado
- Recomendação: contar os POST (como em servicos.spec.ts:160-168) e assertar `validity.valid` do campo do dia e do nome.

### L08-11 — Teste de «sem fornecedor» igual, sem contagem de POST
- Ficheiro: screens/servicos.spec.ts:89
- Área: testes
- Severidade: médio
- Descrição concreta: «sem nome, o fornecedor não é criado» só verifica que o formulário continua aberto (linhas 95-96). Não há contagem de POST para `/api/v1/finance/providers`. No mesmo ficheiro, o teste de fatura sem total (linhas 160-168) faz essa contagem, o que mostra que a técnica existe e não foi usada aqui.
- Estado: confirmado
- Recomendação: contar os POST e assertar que nenhum foi enviado.

### L08-12 — Espera por `networkidle` como prova de que nada foi enviado
- Ficheiro: screens/servicos.spec.ts:166
- Área: testes
- Severidade: médio
- Descrição concreta: `await page.waitForLoadState('networkidle')` (linha 166) serve de espera antes de contar POST (linha 168). `networkidle` não garante que um pedido disparado pelo clique já tenha começado, nem é uma condição determinística do teste. A contagem pode dar zero antes de o pedido sair.
- Cenário de falha: o pedido sai com atraso; a asserção de zero passa e o teste deixa de ser fiável para a regra que testa.
- Estado: plausível (não reproduzido, sem execução)
- Recomendação: esperar por um sinal observável (por exemplo, a mensagem de erro de validação do browser ou a ausência de um pedido com um `waitForRequest` com timeout curto) em vez de `networkidle`.

### L08-13 — Fatura sem total não diz o que é suposto verificar sobre o pedido
- Ficheiro: screens/servicos.spec.ts:151
- Área: testes
- Severidade: médio
- Descrição concreta: o teste «registar fatura» (linha 129) chama `selectProvider` e o teste seguinte (linha 151) abre «Registar fatura» sem escolher fornecedor. O formulário depende de qual fornecedor fica selecionado por omissão, ou seja, do estado deixado pelos testes anteriores do mesmo ficheiro. A asserção de zero POST (linha 168) é o que o teste afirma, mas o fornecedor que receberia a fatura não é conhecido.
- Estado: plausível (depende do comportamento por omissão do ecrã, não verificado no código da app)
- Recomendação: chamar `selectProvider` explicitamente com o fornecedor criado no próprio teste.

### L08-14 — Teste de datas de recorrência de «assinatura cancelada» só verifica a presença do texto
- Ficheiro: screens/recorrencias.spec.ts:260
- Área: testes
- Severidade: médio
- Descrição concreta: o teste fixa a data de fim (`daysAhead(90)`, linha 257) e diz que mostra a última cobrança e quando termina. As asserções (linhas 261 e 268) só verificam a presença dos prefixos «Última cobrança: » e «Termina em », sem a data. Um erro de cálculo da última cobrança (um mês a mais ou a menos) passa.
- Estado: confirmado
- Recomendação: assertar a data calculada, ou pelo menos o formato e o valor esperado da data de fim.

### L08-15 — Limite de dez vencimentos: título promete a lista, o teste só vê a mensagem
- Ficheiro: screens/recorrencias.spec.ts:200
- Área: testes
- Severidade: médio
- Descrição concreta: o teste chama-se «a lista mostra só os dez mais próximos». Cria quatro recorrências e só verifica o texto «Mostram-se só os 10 vencimentos mais próximos.» (linha 206). Não conta as linhas de vencimento. Com quatro regras mensais, o número de vencimentos depende do horizonte de previsão da app: se for menor que 11, a mensagem não aparece e o teste falha por motivo que não tem a ver com o título. Se aparecer, o teste não verifica que estão mesmo dez linhas.
- Estado: confirmado (o título e a asserção não coincidem); o horizonte é plausível
- Recomendação: criar mais vencimentos do que o limite e contar as linhas da tabela de próximos vencimentos (dez).

### L08-16 — `.first()` esconde multiplicidade nas asserções de recorrências
- Ficheiro: screens/recorrencias.spec.ts:76
- Área: testes
- Severidade: baixo
- Descrição concreta: as linhas 76, 90, 151, 159 e 168 usam `rowsOf(...).first()` antes de `toBeVisible`. Uma linha duplicada ou ausente não é detetada, porque `.first()` aceita qualquer uma.
- Estado: confirmado
- Recomendação: assertar a contagem esperada de linhas (`toHaveCount`) ou escolher a linha pela combinação de nome e classificação.

### L08-17 — Testes de relatório anual: título promete o ano escolhido, o CSV só é verificado pelo nome do ficheiro
- Ficheiro: screens/relatorio-anual.spec.ts:136
- Área: testes
- Severidade: médio
- Descrição concreta: o teste chama-se «o CSV descarrega o ano escolhido». Depois de escolher 2020, o clique é seguido só de `suggestedFilename()` a terminar em `.csv` (linha 138). O ano não é verificado no nome, nem o conteúdo do ficheiro.
- Cenário de falha: o CSV descarregado é do ano errado ou está vazio, e o teste passa.
- Estado: confirmado
- Recomendação: assertar que o nome inclui o ano (ou que o pedido levou `year=2020`) e ler o conteúdo descarregado para confirmar o cabeçalho e o ano.

### L08-18 — Relatório anual: asserções com índice posicional e sem nome
- Ficheiro: screens/relatorio-anual.spec.ts:110
- Área: testes
- Severidade: baixo
- Descrição concreta: as linhas 110, 165, 172 leem `.stat__value` com `nth(3)` e `nth(1)` sem identificar o cartão pelo rótulo. O índice 3 é um número mágico sem explicação. Uma alteração na ordem dos cartões troca o total verificado sem que o teste falhe com uma mensagem clara.
- Estado: confirmado
- Recomendação: escolher o cartão pelo rótulo (por exemplo, o cartão «Despesas») e não pela posição.

### L08-19 — Filtro de classe em investimentos: negativa sem controlo positivo e `.last()` posicional
- Ficheiro: screens/investimentos.spec.ts:101
- Área: testes
- Severidade: médio
- Descrição concreta: `getByLabel('Classe').last()` (linha 101) escolhe o filtro por posição, não pelo rótulo do filtro. A asserção seguinte (linha 102) é `toHaveCount(0)` para o CDB, sem verificar que a lista continua renderizada com o filtro de ações (por exemplo, a mensagem de vazio). Se a lista desaparecer por um erro, a negativa passa.
- Estado: confirmado
- Recomendação: escolher o filtro pelo nome acessível que o distingue do formulário e assertar um controlo positivo (linha de outra classe visível, ou mensagem de vazio explícita).

### L08-20 — Textos de rótulo com `.last()` para escolher o botão de submissão
- Ficheiro: screens/servicos.spec.ts:145
- Área: testes
- Severidade: baixo
- Descrição concreta: `getByRole('button', { name: 'Registar fatura', exact: true }).last()` (linhas 145 e 165) usa a posição porque há dois botões com o mesmo nome (o de abrir e o de submeter). Uma mudança de ordem envia o formulário pelo botão errado sem falhar o teste de forma clara.
- Estado: confirmado
- Recomendação: escolher o botão de submissão dentro do formulário (`locator('form')`), como fazem investimentos.spec.ts.

### L08-21 — Filtros, tabelas e seletores CSS frágeis
- Ficheiro: screens/orcamento.spec.ts:28 (também servicos.spec.ts:38 `#provider`, servicos.spec.ts:252 `section.consumo-section`, relatorio-anual.spec.ts:103 `section.card`)
- Área: testes
- Severidade: baixo
- Descrição concreta: `lineOf` usa `.budget-line` (classe CSS), os serviços usam `#provider` e `section.consumo-section`, e o relatório anual usa `section.card`. Não há `data-testid` em `apps/web/src` (verificado com grep: 0 ocorrências), por isso o texto e o papel acessível são a opção correta. Estes seletores CSS, porém, mudam com o estilo, não com o comportamento.
- Estado: confirmado
- Recomendação: preferir o papel e o nome acessível do cabeçalho da secção (`getByRole('region', { name })`) ou acrescentar `data-testid` nos ecrãs se a equipa aceitar.

### L08-22 — Ficheiro de importação: texto de conta duplicada entre testes
- Ficheiro: screens/importar.spec.ts:46
- Área: dados
- Severidade: médio
- Descrição concreta: os testes criam «Conta corrente sintética» por API em cada teste (linhas 46, 68, 107, 121), em vez de um helper com nome único. Na mesma base, a lista de contas fica com várias contas com o mesmo nome (cada teste cria mais uma). Os seletores escolhem pela label (`selectOption({ label: 'Conta corrente sintética (EUR)' })`), o que escolhe a primeira. O resultado depende da ordem dos testes e não de um estado conhecido.
- Cenário de falha: um teste futuro que espere uma conta única pela label recebe a primeira criada por outro teste.
- Estado: confirmado
- Recomendação: criar a conta uma vez no `beforeAll` (ou usar `createAccount` com nome único por teste, como o OFX faz com `tag`).

### L08-23 — Blocos de importação OFX e PDF duplicados; tipo `string | null` passado a `selectOption`
- Ficheiro: screens/importar.spec.ts:214
- Área: testes
- Severidade: baixo
- Descrição concreta: a sequência de escolher categorias (linhas 214-220) repete-se quase igual no teste PDF (linhas 320-326). O valor `salary` vem de `getAttribute('value')`, que devolve `string | null`; o `expect(salary).toBeTruthy()` não estreita o tipo para o TypeScript, e `selectOption(salary)` recebe `string | null`. Isto pode não compilar em modo estrito (não verifiquei o tsconfig nem executei o compilador).
- Estado: plausível (duplicação confirmada; o erro de tipo não foi verificado com o compilador)
- Recomendação: extrair `chooseCategories(page, lines)` para um helper dentro do ficheiro e usar `if (!salary) throw ...` para estreitar o tipo.

### L08-24 — Comentário órfão e enganador antes de `statementFor`
- Ficheiro: screens/importar.spec.ts:179
- Área: outra
- Severidade: baixo
- Descrição concreta: as linhas 179-183 têm dois blocos de comentário seguidos. O primeiro («Opens the import with the synthetic OFX…») descreve `prepareOfxImport`, mas está colado a `statementFor`, que vem antes da função certa.
- Estado: confirmado
- Recomendação: mover o primeiro comentário para cima de `prepareOfxImport` (linha 188).

### L08-25 — Teste de confirmação em segundo plano só verifica o que a simulação devolve
- Ficheiro: screens/importar.spec.ts:240
- Área: E2E
- Severidade: baixo
- Descrição concreta: o teste intercepta os pedidos `confirm` e `confirmation` e devolve os estados que o próprio teste escolheu. «Importadas: 2» vem da resposta simulada (linha 258). Nada verifica que as linhas chegam a `Transações`. O comentário diz que o trabalho do servidor é coberto pelos testes de integração, o que é aceitável, mas o teste não distingue «a página mostra o resultado» de «a importação funcionou». Além disso, `page.unroute` (linhas 260-261) não está num `finally`.
- Estado: confirmado
- Recomendação: manter o teste de protocolo, mas acrescentar a verificação de `Transações` depois de uma confirmação real (sem stub) noutro teste, ou deixar explícito no nome que é só o protocolo da página.

### L08-26 — Valores do OFX e do PDF verificados sem sinal
- Ficheiro: screens/importar.spec.ts:232
- Área: testes
- Severidade: baixo
- Descrição concreta: `toContainText(/18,40\s*€/)` (linha 232, também linha 335) aceita o valor com ou sem sinal. A despesa de 18,40 € deve aparecer com «−», como no jornada.spec.ts:50 e :66. Uma importação que grava a despesa como receita passa.
- Estado: confirmado
- Recomendação: incluir o sinal esperado na expressão regular, como em jornada.spec.ts.

### L08-27 — Documentos por rever: a verificação do que foi importado vê a tabela inteira
- Ficheiro: screens/documentos.spec.ts:101
- Área: testes
- Severidade: médio
- Descrição concreta: depois de «Importar como despesa», a asserção é `expect(page.getByRole('table')).toContainText('12,50')` (linha 101). Verifica só que o número aparece em algum lado da tabela, não que a linha é a despesa do documento. A negativa da linha 118 (`not.toContainText('7,80')`) passa com qualquer tabela que não tenha esse valor, incluindo uma tabela vazia que não mostra nada.
- Cenário de falha: a importação grava 12,50 numa conta errada ou sem categoria, e o teste passa.
- Estado: confirmado
- Recomendação: procurar a linha pela descrição do documento ou pelo número da fatura, e assertar o valor, a conta e a categoria nessa linha.

### L08-28 — Data fixa nos documentos e no OFX pode quebrar a leitura do ecrã de transações no futuro
- Ficheiro: screens/documentos.spec.ts:29
- Área: dados
- Severidade: baixo
- Descrição concreta: o QR usa `F:20261201` (linha 29) e o OFX usa datas de dezembro de 2026 (importar.spec.ts:160, 168). Se `Transações` filtrar por mês atual por omissão (não verificado no código da app: a pesquisa de ficheiros falhou), estes movimentos saem da vista em janeiro de 2027 e os testes que os procuram em `/transacoes` falham.
- Estado: plausível (não verificado)
- Recomendação: derivar a data dos movimentos de `TODAY` (seed.helper.ts:8) ou assertar com o filtro de período explícito.

### L08-29 — Relatório mensal: `any` implícito e casts sobre a resposta da API
- Ficheiro: screens/relatorio.spec.ts:68
- Área: testes
- Severidade: baixo
- Descrição concreta: `(await categories.json()).find(...)` (linha 69) usa `any`; `(await account.json()).id as string` (linha 66) e `(await categories.json())` não são tipados. A categoria escolhida é a primeira de despesa com `parentId`, sem nome, por isso o teste não diz qual categoria espera no relatório.
- Estado: confirmado
- Recomendação: tipar a resposta como `{ id: string; type: string; parentId: string | null; name: string }[]` e escolher a categoria pelo nome, como faz `findCategoryId`.

### L08-30 — Duplicação de registo inline e de criação de contas e movimentos
- Ficheiro: screens/forms.spec.ts:30
- Área: helpers
- Severidade: baixo
- Descrição concreta: forms.spec.ts:30-52, relatorio.spec.ts:23-35 e relatorio-anual.spec.ts:26-38 repetem o registo da casa em vez de usar `registerAccount` de auth.helper.ts. O de forms.spec.ts usa `getByRole('button', { name: 'Criar conta' })` sem `exact` (linha 45), ao contrário do helper. relatorio.spec.ts:61-83 cria conta, categoria e despesa com pedidos inline, em vez de `createAccount` e `recordExpense` de seed.helper.ts. relatorio-anual.spec.ts:65-72 repete o login inline em vez de `loginAs`.
- Estado: confirmado
- Recomendação: usar os helpers existentes; a diferença de `exact` é a única com efeito e deve ser alinhada.

### L08-31 — Helper `categoryIdByName` duplica `findCategoryId`
- Ficheiro: screens/flows.helper.ts:83
- Área: helpers
- Severidade: baixo
- Descrição concreta: `categoryIdByName` (flows.helper.ts:83-91) faz o mesmo que `findCategoryId` (seed.helper.ts:22-30): lê `/api/v1/finance/categories/flat` e procura por nome. Diferem só no erro (`expect` contra `throw`). jornada.spec.ts:46-47 usa os dois para obter ids de categorias. Também `seed.helper.ts:28` usa `throw` enquanto os outros helpers usam `expect`.
- Estado: confirmado
- Recomendação: manter um só (`findCategoryId`) e reexportá-lo ou removê-lo do flows.helper.ts.

### L08-32 — Stubs de navegação com `isVisible()` sem espera
- Ficheiro: screens/navigation.helper.ts:13
- Área: helpers
- Severidade: médio
- Descrição concreta: `if (await toggle.isVisible()) await toggle.click();` (linhas 13-15) decide sem esperar. Se o botão «Menu» ainda não foi renderizado no momento da verificação, o clique é saltado e o link procurado a seguir pode não existir ou estar escondido atrás do menu. O resultado é um teste intermitente, sem mensagem clara.
- Cenário de falha: em ecrã estreito e com carregamento lento, `goToScreen` falha com «link não encontrado» em vez de abrir o ecrã.
- Estado: plausível (condição de corrida, não reproduzida)
- Recomendação: esperar pelo estado do menu (`toggle.waitFor({ state: 'visible' }).catch(...)` ou sempre usar o link após `expect(menu).toBeVisible()`), ou usar a visibilidade do próprio `navigation`.

### L08-33 — Comentário de estado desatualizado em perfil.spec.ts
- Ficheiro: screens/perfil.spec.ts:84
- Área: outra
- Severidade: baixo
- Descrição concreta: o comentário «Last in the file: it changes the password the other tests above log in with» (linha 84) está acima do teste do formato de números (linha 85), que não muda a palavra-passe. O teste que a muda (linha 94) é o último do ficheiro. O comentário induz em erro quem reordenar os testes.
- Estado: confirmado
- Recomendação: mover o comentário para cima do teste da linha 94.

### L08-34 — Confiança em `process.env` no reset: só o nome do host é verificado
- Ficheiro: screens/reset-database.ts:25
- Área: outra
- Severidade: médio
- Descrição concreta: `resetDevelopmentDatabase` aceita qualquer `DATABASE_URL` cujo host seja `localhost` ou `127.0.0.1` e que não esteja marcado como produção no `.env` ou no ambiente (linhas 25-30). Não verifica o nome da base nem a ligação; o comando executado (linhas 31-34, `prisma migrate reset --force --skip-seed`) apaga tudo o que essa base tiver. A regra do projeto pede que o alvo (host, conexão, base e projeto Compose) seja confirmado antes de qualquer operação destrutiva. Um túnel local para outra máquina, ou um nome de base que não seja o de desenvolvimento, passa este guarda. Não abri o `.env` (contém segredos).
- Estado: plausível (a proteção é só pelo host; o conteúdo real do `.env` não foi lido de propósito)
- Recomendação: exigir um nome de base de desenvolvimento explícito (por exemplo, uma variável que só o ambiente de desenvolvimento define) e falhar se não coincidir.

### L08-35 — Fallback de porta 5173 em ~15 specs contradiz a configuração (5273)
- Ficheiro: screens/familia.spec.ts:10 (também documentos.spec.ts:14, importar.spec.ts:11, investimentos.spec.ts:10, jornada.spec.ts:12, login.spec.ts:7, orcamento.spec.ts:12, perfil.spec.ts:10, recorrencias.spec.ts:12, regras.spec.ts:10, relatorio.spec.ts:9, relatorio-anual.spec.ts:10, servicos.spec.ts:11, forms.spec.ts:13)
- Área: outra
- Severidade: baixo
- Descrição concreta: estes ficheiros usam `WEB_PORT ?? 5173`. O `playwright.config.ts:11` define `process.env.WEB_PORT ??= '5273'` antes de os specs carregarem, por isso o fallback 5173 nunca é usado quando se corre pela configuração. Documentos.spec.ts:14, reset-password.spec.ts:13 e perfil.spec.ts:98 usam 5273, que é o que a configuração define. Perfil.spec.ts:98 escreve o porto diretamente em `browser.newContext`.
- Estado: confirmado
- Recomendação: remover os fallbacks dos specs e deixar só `test.use` ou a configuração, para haver um único valor por omissão.

## Ficheiros revistos sem achados além dos listados
- screens/auth.helper.ts, viewer.helper.ts, coverage.fixture.ts: só se verificaram os exports por grep (não estão no lote); não foram lidos integralmente.
- screens/seed.helper.ts: `TODAY` calculado em UTC (`toISOString`) enquanto investimentos.spec.ts:74-76 usa data local com `setDate` e depois UTC; à meia-noite as datas podem diferir (plausível, baixo, sem achado separado).
- screens/viewer.helper.ts: não está no lote; uso confirmado por grep em reset-password.spec.ts:6.

## Nota de cobertura
- Não foram encontrados `waitForTimeout`, `expect(true)`, nem asserções condicionais vazias («se presente, então verifica») nos 19 ficheiros do lote.
- Não foram encontrados dados pessoais reais: os emails são `@example.com` e as palavras-passe são valores de teste.
- Nenhum teste foi executado (conforme a instrução).


### Lote 09 — achados do subagente


Base: worktree /private/tmp/claude-501/s/502352997080/scratchpad/wt-main (origin/main 8c52a256).
Todos os 32 ficheiros da lista foram lidos por inteiro com Read. Caminhos abaixo relativos à raiz do worktree.

### L09-01 — Serviço de base de dados recebe o ENV_FILE inteiro
- Ficheiro: deploy/compose.prod.yaml:32
- Área: scripts (deploy)
- Severidade: médio
- Descrição: o serviço `postgres` usa `env_file: ${ENV_FILE:-.env}`, ou seja, recebe todas as variáveis do ficheiro da API (SESSION_SECRET, DATABASE_URL, BACKUP_AGENT_TOKEN, SYSTEM_INFO_TOKEN, CORS_ORIGINS). O serviço `backup-agent` (linhas 94-98) foi desenhado precisamente para não receber o ENV_FILE da API («Nunca o ENV_FILE da API»), mas o postgres não tem essa restrição de menor privilégio.
- Cenário de falha: qualquer pessoa com acesso ao `docker inspect` ou ao contentor postgres (ou a um dump de ambiente do contentor) vê SESSION_SECRET e DATABASE_URL, que não precisa de ver.
- Estado: confirmado (linha verificada).
- Recomendação: usar um ficheiro de ambiente próprio para o postgres com só POSTGRES_USER, POSTGRES_DB e POSTGRES_PASSWORD, como já se faz para o backup-agent.

### L09-02 — Overrides de mitigação descartam /config.js e /themes/ e usam Host $host
- Ficheiro: deploy/mitigations/sec-001-0.3.0/nginx.conf:75 (e deploy/mitigations/xff-0.3.0/nginx.conf:66); comparar com deploy/nginx.conf:27, 35 e 54
- Área: scripts (deploy)
- Severidade: médio
- Descrição: os ficheiros de mitigação são montados por cima de `/etc/nginx/conf.d/default.conf` do contentor `web`. Comparados com o `deploy/nginx.conf` atual: (a) não têm `location = /config.js` (alias para /tmp/home-erp/config.js, gerado pelo web-entrypoint da ADR-0042); (b) não têm `location /themes/`; (c) usam `proxy_set_header Host $host;`, enquanto o atual usa `$http_host` com o comentário (linha 53) de que a API compara o Host com a Origin incluindo a porta para CSRF.
- Cenário de falha: aplicado com o procedimento de contenção a uma instalação de versão posterior à 0.3.0, `/config.js` passa a responder com `index.html` (fallback SPA), e pedidos de escrita vindos de http://IP:8080 podem ser rejeitados pela verificação CSRF da API por divergência de porta no Host. Os ficheiros são snapshots de 0.3.0, por isso o impacto depende de a versão instalada ser a 0.3.0.
- Estado: confirmado (diferença de conteúdo verificada nas linhas); impacto em versões posteriores plausível.
- Recomendação: gerar os overrides a partir do nginx.conf da release instalada, ou acrescentar o procedimento de verificação que compare as locations; no mínimo, documentar que só se aplicam à 0.3.0.

### L09-03 — Guarda de compatibilidade do restauro passa em silêncio no modo docker
- Ficheiro: deploy/scripts/lib.sh:172
- Área: restauro
- Severidade: alto
- Descrição: no ramo `else` (modo docker, operador no anfitrião), `run_compat()` apenas faz `echo` de que a verificação não está disponível e devolve o código de saída desse `echo` (0). No modo direto, a mesma função devolve código 4 quando o esquema é incompatível ou não comprovadamente seguro. A verificação de compatibilidade fica, portanto, em fail-open no modo docker.
- Cenário de falha: um operador executa um restauro com `HOME_ERP_MODE=docker` (ou o modo por omissão) sobre um backup de esquema incompatível; se o chamador (restore-live.sh / restore-full.sh, não lidos por inteiro neste lote) tratar 0 como compatível, o restauro segue sem a verificação que o modo direto faria.
- Estado: confirmado (linha 172 e valor de retorno verificados); impacto depende de como os restore-*.sh chamam run_compat, que não foi lido.
- Recomendação: devolver erro (código 4 ou similar) no modo docker, ou recusar o restauro nesse modo com mensagem explícita; acrescentar teste que prove que a recusa acontece.

### L09-04 — API parada antes de validar destino e backup
- Ficheiro: deploy/scripts/recover.sh:57 (paragem) e 63-68 (validação do destino dentro do contentor)
- Área: restauro
- Severidade: médio
- Descrição: a API é parada (linha 57) antes de qualquer validação do backup e do destino. O destino só é resolvido dentro do contentor (linhas 65-68), e a existência de `$NAME` nunca é verificada. A única verificação no host é a regex do nome (linha 44).
- Cenário de falha: o operador confirma `RESTAURAR home-erp-...` com um destino escrito mal ou um nome de backup inexistente; a API fica parada, o contentor sai com «Destino não autorizado» ou erro de ficheiro, e o serviço fica indisponível até o operador correr o `up -d --wait` indicado. Não há perda de dados, mas há indisponibilidade evitável.
- Estado: confirmado (ordem das operações verificada).
- Recomendação: validar destino (contra BACKUP_DESTINATIONS) e existência do conjunto e do seu SHA256SUMS antes do `stop api`.

### L09-05 — Confirmação do restauro não mostra o alvo completo
- Ficheiro: deploy/scripts/recover.sh:46-49
- Área: restauro
- Severidade: médio
- Descrição: a confirmação mostra apenas o nome do projeto Compose e o nome do backup. Não mostra o destino resolvido (identificador e caminho), a base de dados (POSTGRES_DB), o host/ligação (POSTGRES_HOST) nem os volumes que serão substituídos. A regra do projeto exige confirmar host, base, volume e projeto antes de operações destrutivas.
- Cenário de falha: o operador tem variáveis de ambiente de outra stack (COMPOSE_PROJECT_NAME, POSTGRES_DB) e confirma por hábito; o restauro substitui a base e os ficheiros da stack errada sem que o ecrã mostre o que vai ser substituído.
- Estado: confirmado (texto do prompt verificado).
- Recomendação: imprimir POSTGRES_HOST, POSTGRES_DB, o diretório de destino resolvido e os volumes (`${PROJECT}-pgdata`, `${PROJECT}-files`) antes do pedido de confirmação.

### L09-06 — Restauro repõe palavras-passe antigas quando o estado atual não foi lido
- Ficheiro: deploy/scripts/reconcile-access.sql:4-5, 12, 62-65
- Área: restauro
- Severidade: médio
- Descrição: o comentário (linhas 4-5) diz que os ficheiros CSV «ficam vazios quando não foi possível ler» o estado atual. Com `cur_users` vazio, o UPDATE da linha 64 não altera nada, e as palavras-passe do backup voltam a valer. O mesmo comentário (linha 62) afirma que «as palavras-passe atuais prevalecem», o que só é verdade quando a leitura teve sucesso. Os acessos têm fail-closed (linha 80, `c.id IS NULL` bloqueia), mas as palavras-passe não.
- Cenário de falha: um atacante ou um utilizador com palavra-passe comprometida que foi trocada depois do backup volta a poder entrar depois de um restauro feito quando a leitura do estado atual falhou (por exemplo, PostgreSQL momentaneamente indisponível durante a leitura).
- Estado: plausível (depende de como o chamador escreve os CSV vazios, que está fora do lote).
- Recomendação: o chamador deve recusar o restauro quando a leitura do estado atual falha, em vez de gravar CSV vazios; ou o SQL deve falhar se `cur_users` estiver vazio quando a base atual tem utilizadores.

### L09-07 — Filtro por tipo não é isolado no teste (não consegue falhar)
- Ficheiro: apps/web/e2e/screens/transactions.spec.ts:62-80
- Área: E2E
- Severidade: médio
- Descrição: a pesquisa `Inexistente sintético` (linha 70) já esvazia a lista. Depois, ao selecionar `INCOME` (linha 77), a asserção da linha 79 (mensagem «Nenhuma transação corresponde…») passa com ou sem filtro por tipo, porque a pesquisa continua ativa. O `waitForResponse` (linha 76) só confirma que o pedido contém `kind=INCOME`, não que o filtro altera o resultado.
- Cenário de falha: o filtro `kind` é ignorado pelo backend ou pelo front; o teste continua verde.
- Estado: confirmado (lógica verificada nas linhas).
- Recomendação: após a pesquisa, limpar a pesquisa e criar uma receita e uma despesa; com o filtro INCOME, afirmar que só a receita aparece e a despesa não.

### L09-08 — Teste de transferência afirma «sem ser receita nem despesa» sem o verificar
- Ficheiro: apps/web/e2e/screens/transactions.spec.ts:174-195 (asserções nas linhas 192-194)
- Área: E2E
- Severidade: médio
- Descrição: o título diz que a transferência «aparece como transferência, sem ser receita nem despesa», mas o teste só verifica o texto da origem → destino e um `getByText('Transferência').first()` dentro da linha. Não verifica a ausência de sinal de receita/despesa, nem totais. O `.first()` na linha 192 e na 194 aceita qualquer correspondência. A asserção da linha 194 é quase redundante, porque a linha já foi filtrada por «Transferência».
- Cenário de falha: a transferência passa a contar como despesa (sinal negativo ou total de despesas alterado); o teste continua verde.
- Estado: confirmado (asserções verificadas).
- Recomendação: afirmar o sinal/tipo da linha (ex.: sem prefixo + ou −) e que os totais de receitas e despesas da página não mudam.

### L09-09 — Teste de correção não verifica o histórico nem o motivo prometidos no título
- Ficheiro: apps/web/e2e/screens/transactions.spec.ts:375-401 (asserções nas linhas 399-400)
- Área: E2E
- Severidade: médio
- Descrição: o título diz «o errado fica no histórico com o motivo», e o motivo «Valor lido errado» é preenchido (linha 389). As asserções são só de lista: a linha com 15,00 aparece uma vez (399) e a de 12,50 não aparece (400). Nada confirma que o registo original existe no histórico nem que o motivo foi gravado.
- Cenário de falha: a correção apaga o original em vez de o anular, ou não grava o motivo; a lista fica igual e o teste continua verde.
- Estado: confirmado (asserções verificadas).
- Recomendação: abrir o histórico (ou o detalhe) do movimento e afirmar o original, o motivo e o estado de correção.

### L09-10 — Teste de conversão de moeda: localizador ambíguo e asserção sem âmbito
- Ficheiro: apps/web/e2e/screens/transactions.spec.ts:360 (localizador) e 372 (asserção)
- Área: E2E
- Severidade: médio
- Descrição: `getByLabel(/^Valor/)` (linha 360) é regex sem `exact`, por isso corresponde também ao rótulo «Valor original» (linha 363). Se ambos estiverem no DOM, o `fill` do Playwright falha por violação de strict mode. Na linha 372, `getByText(/18,50\s*€/).first()` aceita qualquer texto com «18,50 €» (por exemplo, um total), e não confirma que o valor original (100,5 BRL) fica fora dos montantes, que é o que o comentário das linhas 370 afirma.
- Cenário de falha: (a) o teste falha por localizador ambíguo, não por regressão; (b) o total de cartão passa a somar o valor original e o teste continua verde.
- Estado: plausível (o localizador depende de a label «Valor original» estar renderizada com o formulário aberto; não foi executado, por regra).
- Recomendação: usar `{ exact: true }` com o rótulo completo; afirmar a linha da compra com o valor faturado e, separadamente, o valor original, e que os totais não o incluem.

### L09-11 — Teste de cancelamento não confirma que o movimento saiu da lista
- Ficheiro: apps/web/e2e/screens/transactions.spec.ts:304-323 (asserção final na linha 322)
- Área: E2E
- Severidade: médio
- Descrição: depois do DELETE, o teste só verifica que o diálogo fechou (linha 322). Não verifica que o movimento desapareceu da lista, nem que o motivo «Engano sintético» (linha 316) ficou registado. A resposta DELETE (linha 319) é capturada com um URL genérico (`includes('/api/v1/finance/transactions/')`).
- Cenário de falha: o cancelamento falha no servidor mas o diálogo fecha por outro caminho, ou a linha continua visível; o teste passa.
- Estado: confirmado (asserções verificadas).
- Recomendação: afirmar que a linha deixa de aparecer (ou aparece como anulada) e que o motivo é mostrado no histórico.

### L09-12 — Testes dependem da ordem do ficheiro (conta criada por um teste anterior)
- Ficheiro: apps/web/e2e/screens/transactions.spec.ts:305, 326, 345
- Área: E2E
- Severidade: médio
- Descrição: os testes de anulação (305), paginação (326) e moeda estrangeira (345) chamam `loginAs(page, ACCOUNT)` sem garantir que a conta existe. A conta só é criada pelo teste `registerAndLogin` das linhas 31-47, que executa antes em modo serial (linha 15). Se um destes testes for executado isolado (`-g`), ou se o primeiro teste falhar, o login falha. O `beforeAll` (linhas 26-29) faz reset da base, portanto nenhum destes testes tem estado próprio garantido.
- Cenário de falha: `playwright test -g "anula"` falha com login recusado; em CI com sharding ou retry por teste, o resultado depende da ordem.
- Estado: confirmado (ausência de registo nos três testes verificada).
- Recomendação: cada teste deve garantir a sua conta (registo idempotente ou fixture `ensureAccount`), sem depender do teste anterior.

### L09-13 — Teste de paginação não verifica o conteúdo das páginas
- Ficheiro: apps/web/e2e/screens/transactions.spec.ts:325-342 (asserções nas linhas 338 e 341)
- Área: E2E
- Severidade: médio
- Descrição: o teste semeia 101 despesas e afirma apenas que o botão «← Primeira página» aparece e desaparece. Não confirma que a primeira página tem 100 linhas, que a segunda tem a 101.ª (ou a mais antiga), nem que os conteúdos mudam ao paginar. O comentário da linha 328 fala de «100 linhas por página», mas nada o afirma.
- Cenário de falha: a paginação repete a primeira página ou perde a última linha; os botões continuam a aparecer e o teste passa.
- Estado: confirmado (asserções verificadas).
- Recomendação: contar linhas em cada página e afirmar que a união das duas páginas tem os 101 movimentos sem repetição.

### L09-14 — Helper de viewer mascara a causa de falha no login
- Ficheiro: apps/web/e2e/screens/viewer.helper.ts:35-44
- Área: testes (E2E)
- Severidade: médio
- Descrição: qualquer `login` que não seja 2xx (linha 38) é tratado como «o viewer não existe» e dispara um convite e um registo. Um 401 (palavra-passe errada), um 429 (limite de login da mitigação SEC-001 descrita em deploy/mitigations), um 500 ou uma falha de rede acionam o mesmo caminho. Só o registo falhado (linha 43) é reportado, com mensagem genérica.
- Cenário de falha: o viewer existe com outra palavra-passe, ou o login está limitado; o helper tenta convidar de novo, a API responde 409 ou o convite é recusado, e a mensagem «invite refused» leva a investigar o convite e não o login.
- Estado: confirmado (ramificação verificada nas linhas 35-44).
- Recomendação: convidar/registar apenas quando o login responde 401 e o utilizador não existe (o que a API deve distinguir); reportar outros códigos de forma explícita.

### L09-16 — Contexto do browser nunca é fechado
- Ficheiro: apps/web/e2e/screens/viewer.helper.ts:32-33
- Área: testes (E2E)
- Severidade: baixo
- Descrição: `viewerPage` cria um `browser.newContext` a cada chamada, sem devolver nem fechar o contexto. Cada chamada acumula um contexto aberto até ao fim do worker.
- Cenário de falha: um ficheiro com muitas chamadas aumenta a memória do browser; sem falha funcional imediata.
- Estado: confirmado.
- Recomendação: devolver `{ page, context }` ou usar o fixture de contexto do Playwright para que seja fechado no fim do teste.

### L09-17 — Teste de recategorização não verifica a regra criada nem a categoria persistida
- Ficheiro: apps/web/e2e/screens/transactions.spec.ts:269-273
- Área: E2E
- Severidade: baixo
- Descrição: após «Criar regra», o teste só espera o POST (270) e a fecho da proposta (273). Não confirma que a regra existe (GET de regras) nem que a linha mantém a categoria escolhida após o refresh.
- Cenário de falha: a API responde 201 sem gravar a regra; o teste passa.
- Estado: confirmado.
- Recomendação: consultar `/api/v1/finance/categorization/rules` e afirmar a regra, e recarregar a página para ver a categoria persistida.

### L09-18 — Comentário diz que o registo de acesso é «sempre» fechado, mas não é
- Ficheiro: deploy/scripts/reconcile-access.sql:57-59 (comentário na linha 58)
- Área: restauro
- Severidade: baixo
- Descrição: o comentário afirma «Public registration is always closed by a restore». A atualização de `registrationOpen = false` só corre se `has_settings AND admin_id IS NOT NULL` (linha 57). Um backup com `instance_settings` e sem utilizadores deixa o registo aberto.
- Cenário de falha: restauro de um backup sem utilizadores (ex.: com `--allow-empty-target`) deixa o registo público aberto.
- Estado: plausível (o caso exige backup sem utilizadores, que o retention normalmente exclui).
- Recomendação: fechar o registo sempre que `has_settings`, mesmo sem administrador, ou corrigir o comentário.

### L09-19 — Comentário diz «numa transação» mas o script não tem BEGIN/COMMIT
- Ficheiro: deploy/scripts/reconcile-access.sql:1-2
- Área: restauro
- Severidade: baixo
- Descrição: o cabeçalho diz que o script corre «in one transaction». Não há BEGIN/COMMIT, e os `\copy` e as tabelas temporárias correm em autocommit. Só o bloco DO é atómico por si.
- Cenário de falha: se o chamador não usar `psql -1`, uma falha entre os `\copy` e o DO deixa as tabelas temporárias de sessão, sem efeito nos dados; o risco real é baixo, mas o comentário está errado.
- Estado: confirmado (ausência de BEGIN/COMMIT verificada).
- Recomendação: acrescentar BEGIN/COMMIT ao ficheiro ou corrigir o comentário e documentar o `psql -1` no chamador.

### L09-20 — Erro de leitura das migrações escondido com fallback para «none»
- Ficheiro: deploy/scripts/lib.sh:151
- Área: restauro
- Severidade: baixo
- Descrição: `psql ... > "$live" 2>/dev/null || live=none` apaga o stderr e passa o texto «none» como caminho de ficheiro ao compat-cli (linha 153). A segurança depende de o compat-cli falhar com um caminho inexistente; isso não é verificado aqui (apps/backup-agent/src/compat-cli.ts não está no lote).
- Cenário de falha: falha de ligação ao PostgreSQL durante o cálculo de compatibilidade; se o compat-cli tratar um ficheiro em falta como «sem migrações», a verificação passa com base de comparação vazia.
- Estado: plausível.
- Recomendação: falhar explicitamente (`die`) quando a leitura das migrações da base falha, sem usar o sentinela «none».

### L09-21 — Backup por omissão grava dentro da árvore do repositório
- Ficheiro: deploy/scripts/backup.sh:37 (comentário contraditório na linha 7)
- Área: backup
- Severidade: baixo
- Descrição: o cabeçalho diz «Os backups vão para um diretório FORA do repositório», mas `BACKUP_DIR="${BACKUP_DIR:-$DEPLOY_DIR/../backups}"` resolve para `<raiz do repo>/backups`. O `.gitignore` (linha 23, `/backups/`) impede que sejam versionados, mas os dados reais ficam na árvore de trabalho.
- Cenário de falha: `git clean -fdx` ou apagar o clone apaga os backups; ou cópia do repositório para outro sítio leva dados pessoais.
- Estado: confirmado (valor por omissão e comentário verificados).
- Recomendação: exigir BACKUP_DIR explícito, ou usar por omissão um caminho fora do repositório, e corrigir o comentário.

### L09-22 — Token de informação do sistema fora da documentação de instalação
- Ficheiro: deploy/scripts/gen-secrets.sh:26; deploy/.env.example (sem a variável); deploy/infisical/README.md:12 (lista de segredos sem a variável)
- Área: outra (configuração)
- Severidade: baixo
- Descrição: `gen-secrets.sh` gera `SYSTEM_INFO_TOKEN`, mas `.env.example` e a lista de segredos do Infisical não a mencionam. `apps/api/src/platform/system/system.controller.ts:11` diz que sem o token o endpoint responde 404, sem erro de arranque.
- Cenário de falha: instalação por Infisical sem a variável; `GET /api/v1/system/version` responde 404 e ninguém percebe porquê.
- Estado: confirmado.
- Recomendação: acrescentar a variável ao `.env.example` e à lista do README.

### L09-23 — Comentário do nginx de mitigação com frase truncada
- Ficheiro: deploy/mitigations/sec-001-0.3.0/nginx.conf:4-7
- Área: outra (documentação)
- Severidade: baixo
- Descrição: a linha 7 começa a meio de frase («# simultâneos passavam todos. Admite-se UM pedido…»); falta o início da frase, que existe na mitigação xff (linhas 3-4).
- Cenário de falha: quem lê o ficheiro não percebe porque é que a regra existe.
- Estado: confirmado.
- Recomendação: repor a frase (ou copiar o cabeçalho de mitigations/xff-0.3.0/nginx.conf).

### L09-24 — Regra de limitação duplicada em dois ficheiros de mitigação
- Ficheiro: deploy/mitigations/xff-0.3.0/nginx.conf:7-13 e deploy/mitigations/sec-001-0.3.0/nginx.conf:10-16
- Área: outra
- Severidade: baixo
- Descrição: o bloco `map` e `limit_conn_zone` e o `location = /erp-write-rule` (versão 2) estão copiados nos dois ficheiros. Uma correção só num deles deixa a outra mitigação com a regra antiga, e o verify.sh só confirma a versão declarada.
- Cenário de falha: a regra é corrigida num ficheiro; a instalação que usa o outro continua vulnerável com `erp-write-rule 2` declarado.
- Estado: plausível (risco de manutenção).
- Recomendação: manter uma só fonte da regra, ou um teste estático que compare os dois blocos.

### L09-25 — Aviso de «não usar em conjunto» só existe em comentário
- Ficheiro: deploy/mitigations/sec-001-0.3.0/compose.yaml:3 (comentário «never both») e deploy/mitigations/xff-0.3.0/compose.yaml:1-3
- Área: scripts (deploy)
- Severidade: baixo
- Descrição: os dois overrides montam ambos em `/etc/nginx/conf.d/default.conf`. Se forem usados juntos, o Compose aplica a montagem de forma não definida; nada no script impede isso.
- Cenário de falha: o operador junta os dois ficheiros por engano; a versão efetiva do nginx é a última montagem, sem aviso.
- Estado: plausível.
- Recomendação: validar no procedimento (ou no verify.sh) que só um override está ativo.

### L09-26 — Modelo do Infisical não define permissões dos ficheiros renderizados
- Ficheiro: deploy/infisical/agent-config-home-erp.yaml:12-23 (comparar com deploy/infisical/README.md:15, que exige root:root 0600)
- Área: outra (configuração)
- Severidade: baixo
- Descrição: os blocos `templates` não definem `perms`. O README exige 0600 root:root no diretório, mas o ficheiro renderizado depende do default do Agent.
- Cenário de falha: o `.env` com segredos fica legível por outro utilizador do host se o default do Agent for mais permissivo.
- Estado: plausível (default do Agent não verificado).
- Recomendação: definir `perms: 0600` explicitamente nos dois templates e confirmar com `stat` após o primeiro render.

### L09-27 — Variável `sourcemap` publica código-fonte no frontend
- Ficheiro: apps/web/vite.config.ts:19 (copiado por deploy/Dockerfile.web:26 e servido por deploy/nginx.conf:73-76)
- Área: outra
- Severidade: baixo
- Descrição: `build: { sourcemap: true }` gera ficheiros `.map` com o código-fonte original dentro de `dist`, que o Dockerfile copia para a imagem nginx e que o nginx serve publicamente.
- Cenário de falha: quem acede ao ERP na LAN (ou a um proxy) descarrega o código-fonte completo do frontend.
- Estado: confirmado (configuração e cópia verificadas); a exposição depende de haver mais do que um utilizador ou de o servidor ser acessível de fora.
- Recomendação: `sourcemap: false` para a imagem de produção, ou manter os maps fora da imagem.

### L09-28 — Comentário sobre cobertura cita opção que não existe na configuração
- Ficheiro: apps/web/vite.config.ts:26
- Área: outra (documentação)
- Severidade: baixo
- Descrição: o comentário diz «ficheiros sem testes (all: true)», mas a configuração não define `coverage.all`; o `include` (linha 27) é que define o âmbito.
- Cenário de falha: quem mexer na cobertura assume que `all: true` está ativo.
- Estado: plausível (a opção `all` foi removida em versões recentes do Vitest; não verificado na versão instalada).
- Recomendação: corrigir o comentário para descrever o `include`.

### L09-29 — Script de testes passa sem testes
- Ficheiro: apps/web/package.json:13
- Área: testes
- Severidade: baixo
- Descrição: `"test": "vitest run --passWithNoTests"` faz com que a ausência total de testes unitários passe sem aviso.
- Cenário de falha: os ficheiros de teste são apagados ou o `include` do Vitest deixa de os apanhar; o `pnpm test` continua verde.
- Estado: confirmado.
- Recomendação: remover `--passWithNoTests`, ou afirmar um número mínimo de testes em CI.

### L09-30 — Comentário de compose.prod desatualizado (versão e sistema operativo)
- Ficheiro: deploy/compose.prod.yaml:1 («Debian 13»), :6 («HOME_ERP_VERSION=0.2.0»); deploy/Dockerfile.api:2 («Debian 13»)
- Área: outra (documentação)
- Severidade: baixo
- Descrição: as imagens base são `*-bookworm` (Debian 12): `deploy/Dockerfile.api:6`, `deploy/compose.prod.yaml:30` (postgres:17-bookworm), `deploy/Dockerfile.backup-agent:9-10`. O exemplo de instalação usa 0.2.0, quando `.env.example:23` usa 0.3.0 e o `package.json` do web diz 1.3.0.
- Cenário de falha: quem instala segue um exemplo com versão antiga e um sistema operativo errado na documentação.
- Estado: confirmado.
- Recomendação: alinhar os comentários com as imagens e a versão atual, ou remover os números fixos.

### L09-31 — Nome de variável local `set` em plan_retention
- Ficheiro: deploy/scripts/lib.sh:344-346
- Área: scripts
- Severidade: baixo
- Descrição: a variável local chama-se `set`, o mesmo nome do comando embutido do shell. Funciona, mas confunde a leitura de `set -e` e de `set --` neste ficheiro, que usa `set -euo pipefail` no topo.
- Cenário de falha: edição futura que use `set ...` dentro da função pensando no comando e altere a variável.
- Estado: confirmado.
- Recomendação: renomear para `setdir` ou `backup_set`.

---
Nota sobre ficheiros sem achado: os dois verify.sh de mitigação (sec-001 e xff) e add-agent-token.sh têm `set -euo pipefail`, variáveis citadas e recusas de sobrescrita; não se encontrou defeito concreto neles. Numeração L09-15 foi retirada por não corresponder a achado (intervalo intencionalmente vazio).


### Lote 10 — achados do subagente


Revisão só de leitura sobre o worktree `scratchpad/wt-main` (origin/main 8c52a256).
Todos os 23 ficheiros da lista foram lidos por inteiro com Read. Confirmações extra
(só grep/ls/sed de leitura) em `deploy/scripts/lib.sh`, `deploy/scripts/backup.sh`,
`deploy/compose.prod.yaml`, `compose.yaml`, `deploy/nginx.conf`, `apps/web/package.json`,
`apps/api/package.json`. Nada foi executado.

Contagem: alto 1 · médio 17 · baixo 28.

### L10-01 — Restauro segue sem backup de segurança quando a linha RESULT não sai
- Ficheiro: deploy/scripts/restore-full.sh:54-64
- Área: restauro
- Severidade: médio
- Descrição concreta: o nome do backup de segurança é extraído com `sed` da linha `RESULT name=`. Se `SAFETY` ficar vazio, não há validação. O `damaged_originals` é então calculado sobre `dirname "$DIR"/` (a pasta pai), a condição do aviso (`-n "$SAFETY" && -n "$damaged"`) é falsa, e o script avança para `restore-live.sh` sem aviso e sem backup de segurança.
- Cenário de falha: `backup.sh` termina com código 0 mas sem a linha RESULT (formato alterado, saída perdida). O restauro real substitui a base e os ficheiros sem cópia do estado atual, e nada no log o indica.
- Estado: confirmado (linhas lidas); o cenário depende de a linha RESULT deixar de sair, o que hoje não acontece (backup.sh:112).
- Recomendação: `[[ -n "$SAFETY" ]] || die "backup de segurança sem nome registado"` antes de L57, a não ser que `--skip-safety-backup` tenha sido pedido.

### L10-02 — Modo docker do ensaio marca o conjunto como ensaiado sem verificar compatibilidade
- Ficheiro: deploy/scripts/restore-isolated.sh:76 (e deploy/scripts/lib.sh:172, `run_compat` do modo docker)
- Área: restauro
- Severidade: médio
- Descrição concreta: no modo docker, `run_compat` só faz `echo` e devolve 0. O ensaio chama-o sem argumentos (L76), não falha, escreve a marca `REHEARSED` (L85-87) e imprime "RESTAURO ISOLADO OK". A marca protege o conjunto da retenção como "o que se prova restaurar" (plan_retention, lib.sh:354-355 e comentários de restore-isolated.sh:17-19).
- Cenário de falha: um conjunto incompatível com a versão de destino é ensaiado em modo docker, fica marcado como ensaiado, passa a ser protegido da retenção e é apresentado como restaurável.
- Estado: confirmado.
- Recomendação: no modo docker, falhar (`die`) quando a compatibilidade não pode ser verificada, ou não escrever `REHEARSED` nesse caso.

### L10-03 — Erro ao consultar a base não é tratado como incerteza na saída sem alteração
- Ficheiro: deploy/scripts/restore-live.sh:186-196
- Área: restauro
- Severidade: médio
- Descrição concreta: `[[ "$HAD_DB" == 0 ]] || db_state "$DB" || now=$?` guarda o código 2 de `db_state` (erro de consulta) em `now`, mas só se bloqueia o caso `now == 1`. Com código 2 o script cai em `clear_maint` (L192) e sai com 1 ("nada foi alterado"). O comentário de L183-184 diz que, se a base não puder ser confirmada, o bloqueio fica. `db_exists` (L90-93) trata o código 2 corretamente, este caminho não.
- Cenário de falha: o PostgreSQL deixa de responder na fase final de um restauro que falhou antes da troca. O bloqueio de escritas é removido sem confirmar que a base de destino continua lá.
- Estado: confirmado (lógica lida nas linhas indicadas).
- Recomendação: tratar `now == 2` como `STAY_BLOCKED` (ou usar `db_exists`), em vez de só `now == 1`.

### L10-04 — Dotfiles do volume não são postas de lado antes de importar o arquivo
- Ficheiro: deploy/scripts/restore-live.sh:330 e :332
- Área: restauro
- Severidade: baixo
- Descrição concreta: `find "$FILES_DIR" ... ! -name '.*' -exec mv -t "$OLDF"` deixa de fora os nomes com ponto. Depois, `find "$STAGE" ... -exec mv -t "$FILES_DIR"` move as entradas preparadas, incluindo as que começam por ponto. Se o arquivo tiver uma entrada com o mesmo nome de um dotfile atual, o `mv` substitui-o sem cópia, e o rollback (L117-122) não o repõe.
- Cenário de falha: um arquivo com `.algo` coincidente com um ficheiro oculto atual do volume de ficheiros.
- Estado: plausível (depende do conteúdo real dos volumes, que não foi verificado).
- Recomendação: pôr de lado também os dotfiles (excluindo só `.restore-staging-*` e `.pre-restore-*`), ou recusar arquivos com entradas que comecem por ponto.

### L10-05 — Reconciliação de acessos pode usar uma cópia `_pre_restore_` antiga
- Ficheiro: deploy/scripts/restore-live.sh:258-276 (e :283-285)
- Área: restauro | segurança
- Severidade: médio
- Descrição concreta: se a base atual estiver inacessível, `recover_access_state` escolhe a cópia `_pre_restore_` "mais recente" pela ordem `copy_order` e exporta dela `passwordHash`, `hashVersion`, `isActive` e os vínculos. Essa cópia pode ser anterior ao estado real. `reconcile-access.sql` aplica esses dados à base restaurada.
- Cenário de falha: um utilizador desativado ou com palavra-passe trocada depois da cópia volta a ter o acesso que tinha nessa cópia.
- Estado: plausível (o conteúdo de `reconcile-access.sql` e de `copy_order` não foi lido, por estar fora do lote).
- Recomendação: não reconciliar a partir de cópia que não seja o estado atual, ou exigir confirmação explícita do proprietário nesse caso e registá-la no log.

### L10-06 — Aviso de acesso diz que o administrador pode entrar, mas o administrador também pode estar vazio
- Ficheiro: deploy/scripts/restore-live.sh:279-280
- Área: restauro
- Severidade: baixo
- Descrição concreta: no ramo de falha, os três CSV são esvaziados (incluindo `cur_admin.csv`), e a mensagem diz "Só o administrador pode entrar". Com `cur_admin.csv` vazio, a reconciliação pode não deixar ninguém com acesso de administração.
- Cenário de falha: a leitura falha, o restauro continua e a instância fica sem nenhum utilizador capaz de entrar como administrador.
- Estado: plausível (depende de `reconcile-access.sql`, não lido).
- Recomendação: rever a mensagem, ou manter o administrador em falta como caso separado com aviso próprio.

### L10-07 — Comentário sobre "microssegundos" não corresponde ao código
- Ficheiro: deploy/scripts/restore-live.sh:40, :66-69
- Área: scripts
- Severidade: baixo
- Descrição concreta: os comentários dizem "microsecond precision" e "Append microseconds". O código usa um contador `attempt % 1000000` e escreve `Z-<contador>`, não microssegundos.
- Cenário de falha: quem lê o código deduz uma unicidade temporal que não existe; a colisão é evitada só pelos testes de existência em L62.
- Estado: confirmado.
- Recomendação: corrigir o comentário ("sufixo sequencial após colisão").

### L10-08 — Hook de teste no caminho destrutivo de produção
- Ficheiro: deploy/scripts/restore-live.sh:335-336
- Área: restauro
- Severidade: baixo
- Descrição concreta: `RESTORE_TEST_FAIL_AFTER_SWAP` é lido do ambiente e, se definido, provoca `die` depois da troca de base e de ficheiros. O comentário diz "nunca definido em produção", mas nada o impede.
- Cenário de falha: uma variável herdada do ambiente do contentor força o rollback num restauro real.
- Estado: confirmado.
- Recomendação: aceitar o hook apenas quando um segundo sinal explícito de teste estiver presente, ou movê-lo para um script de teste.

### L10-09 — Verificação do manifesto usa `grep` sem `-w` para `meta=2`, ao contrário do resto do código
- Ficheiro: deploy/scripts/verify-backup.sh:17-22 (comparar com deploy/scripts/lib.sh:354, que usa `grep -qw`)
- Área: backup
- Severidade: baixo
- Descrição concreta: `grep -q 'meta=2' INFO.txt` aceita qualquer ocorrência da subcadeia (por exemplo `meta=20`). Além disso, no ramo antigo (sem `meta=2`) INFO.txt e migrations.txt não ficam cobertos pelo manifesto; `damaged_originals` (lib.sh:26) lê o INFO.txt sem verificação nesse caso.
- Cenário de falha: a alteração de INFO.txt só passa a não ser detetada se o manifesto também for reescrito, por isso o risco é baixo.
- Estado: confirmado (diferença de comportamento); risco plausível.
- Recomendação: usar a mesma regra (`grep -qw`, ou melhor um parser de campos) nos dois sítios e exigir `meta=2` em conjuntos novos.

### L10-10 — Caminho fixo em `/tmp` para o `config.js` do contentor web
- Ficheiro: deploy/web-entrypoint.d/10-home-erp-config.sh:25-26
- Área: segurança
- Severidade: baixo
- Descrição concreta: `mkdir -p /tmp/home-erp` e escrita direta em `/tmp/home-erp/config.js`, sem `mktemp` nem verificação de que o diretório pertence ao processo. O valor do tema é validado (L8-12), por isso não há injeção de JS.
- Cenário de falha: num contentor com outros utilizadores, um atacante local cria o diretório antes do arranque e o `config.js` servido pelo nginx passa a ser o dele.
- Estado: plausível (depende de haver outros utilizadores no contentor).
- Recomendação: escrever em caminho do próprio nginx (`/usr/share/nginx/html` ou equivalente) ou verificar o dono antes de escrever.

### L10-11 — `style-src` aceita `'unsafe-inline'`
- Ficheiro: deploy/security-headers.conf:4
- Área: segurança
- Severidade: baixo
- Descrição concreta: a CSP inclui `style-src 'self' 'unsafe-inline'`, o que enfraquece a proteção contra injeção de estilos. Os cabeçalhos são incluídos em cada `location` (deploy/nginx.conf:24-74), por isso a herança está correta.
- Cenário de falha: injeção de HTML que aplique estilos inline (exfiltração por seletores CSS, sobreposição de interface).
- Estado: confirmado.
- Recomendação: usar hashes ou nonces para os estilos necessários, ou documentar a exceção e a razão em `docs/`.

### L10-12 — Exemplo de tema "alto contraste" com escala de cinzentos não monótona
- Ficheiro: deploy/themes-examples/alto-contraste.css:15-22
- Área: outra
- Severidade: baixo
- Descrição concreta: `--slate-700: #64748b` é mais claro que `--slate-600: #334155` e `--slate-500: #475569`; `--slate-800` duplica `--slate-600` (#334155). Num exemplo de contraste elevado, a escala devia ser monótona. O comentário do cabeçalho remete para um teste (`installed-themes`) que não verifica a qualidade dos valores.
- Cenário de falha: o proprietário copia o exemplo e obtém um tema com texto secundário de contraste insuficiente.
- Estado: confirmado (valores lidos); o efeito sobre a camada semântica não foi verificado.
- Recomendação: corrigir a escala e medir o contraste dos pares usados (WCAG 4.5:1) antes de publicar o exemplo.

### L10-13 — Entrada morta na configuração ESLint (seed)
- Ficheiro: eslint.config.mjs:257 (com ignore em :42)
- Área: outra
- Severidade: baixo
- Descrição concreta: `apps/api/prisma/seed.ts` está em `ignores` (L42), mas também aparece no bloco `files` de testes e seed (L257). Esse bloco nunca se aplica ao ficheiro.
- Cenário de falha: nenhum imediato; a configuração parece cobrir o seed e não cobre.
- Estado: confirmado.
- Recomendação: remover o ficheiro desse bloco ou o comentário que explica o ignore.

### L10-14 — `pnpm lint` não cobre `packages/`, e `@home-erp/i18n` não tem scripts
- Ficheiro: package.json:16 e packages/i18n/package.json:1-11
- Área: outra
- Severidade: baixo
- Descrição concreta: `"lint": "eslint apps"` ignora `packages/`. `packages/i18n/package.json` não tem `scripts`, por isso `pnpm -r typecheck`, `test` e `build` (package.json:15-18) não o executam diretamente. O `format` cobre `packages/`, o `lint` não.
- Cenário de falha: erros de tipo ou de lint no catálogo de textos só aparecem se `apps/web` os importar; o resto passa sem verificação.
- Estado: confirmado (configuração); efeito dependente de imports, plausível.
- Recomendação: incluir `packages` no `lint` e acrescentar `typecheck` ao i18n (ou documentar que é verificado por `apps/web`).

### L10-15 — Gatilhos de `ci-scope` que o job de backup não executa
- Ficheiro: scripts/ci-scope.sh:124 (comparar com scripts/ci-backup.sh:33-37)
- Área: scripts
- Severidade: baixo
- Descrição concreta: ci-scope marca o job de backup para `scripts/test-restore-*` (inclui `test-restore-concurrency.mjs`), `scripts/test-upgrade.mjs`, `scripts/test-boot-guard.mjs` e `scripts/test-archive-members.sh`. ci-backup.sh corre apenas cinco suites e nenhuma destas quatro.
- Cenário de falha: uma alteração a `test-archive-members.sh` faz correr o job de backup, que não exercita esse teste; a alteração pode passar.
- Estado: plausível (se estes testes forem corridos noutro workflow, o risco desaparece; não verificado, o `.github` não está no worktree).
- Recomendação: acrescentar esses testes a `ci-backup.sh` ou remover os gatilhos que não os executam.

### L10-16 — Guarda de `ci-integration` baseada só numa variável de ambiente
- Ficheiro: scripts/ci-integration.sh:9 e :12
- Área: segurança | scripts
- Severidade: baixo
- Descrição concreta: o script só arranca se `GITHUB_ACTIONS=true`, e então cria um PostgreSQL com `POSTGRES_HOST_AUTH_METHOD=trust` em `127.0.0.1:5432`, sem `trap` para remover o contentor `ci-postgres`. Qualquer shell que defina essa variável contorna a guarda.
- Cenário de falha: o proprietário define `GITHUB_ACTIONS=true` num Mac, o contentor fica a correr com autenticação trust na porta 5432 e um segundo `docker run --name ci-postgres` falha na execução seguinte.
- Estado: confirmado.
- Recomendação: verificar também `CI=true` e um runner conhecido, e remover o contentor num `trap EXIT`.

### L10-17 — Espera pelo PostgreSQL sem verificação do resultado
- Ficheiro: scripts/ci-integration.sh:16-19
- Área: scripts
- Severidade: baixo
- Descrição concreta: o ciclo `for ... do pg_isready && break; sleep 1; done` não verifica se saiu por sucesso. Se o servidor nunca ficar pronto, o script segue para `prisma migrate deploy`, que falha com erro de ligação menos claro.
- Cenário de falha: arranque lento do contentor; a mensagem de erro não indica o motivo.
- Estado: confirmado.
- Recomendação: `pg_isready ... || { echo "PostgreSQL não arrancou"; exit 1; }` depois do ciclo.

### L10-18 — Imagens de PostgreSQL com tag flutuante
- Ficheiro: scripts/ci-integration.sh:12 (`postgres:17-alpine`) e deploy/scripts/lib.sh:15 (`postgres:17-bookworm`, usada para `pg_dump`/`pg_restore` de backups)
- Área: segurança | backup
- Severidade: baixo
- Descrição concreta: as imagens são referidas por tag, sem digest. A imagem de ferramentas do backup faz `pg_restore` e `pg_dump`; a versão pode mudar sem aviso.
- Cenário de falha: uma nova versão mínima altera o formato ou o comportamento do dump, e o ensaio de restauro deixa de ser reprodutível.
- Estado: confirmado.
- Recomendação: fixar digest ou versão menor exata, e registar a versão usada no INFO.txt.

### L10-19 — `audit-functional.mjs` aceita qualquer URL e escreve dados nela
- Ficheiro: scripts/audit-functional.mjs:8
- Área: segurança | E2E
- Severidade: alto
- Descrição concreta: `BASE = process.argv[2] ?? 'http://127.0.0.1:3333'` sem nenhuma verificação de endereço local. O script regista utilizadores, cria contas, cartões, faturas e lançamentos, e faz tentativas de login. O `run.mjs` recusa explicitamente endereços que não sejam locais (run.mjs:13-16); este script não.
- Cenário de falha: `node scripts/audit-functional.mjs https://<servidor>` (ou o host de produção futuro) cria dados financeiros e contas reais de teste e faz 24 tentativas de login falhadas contra um email criado pelo próprio script. Viola a fronteira de produção do AGENTS.md.
- Estado: confirmado.
- Recomendação: aplicar a mesma guarda de `run.mjs` (`^http://(127\.0\.0\.1|localhost):\d+$`) antes de qualquer pedido.

### L10-20 — Comparação de dois valores indefinidos passa
- Ficheiro: scripts/audit-functional.mjs:105-107
- Área: E2E
- Severidade: médio
- Descrição concreta: `check('utilizador inexistente = 401 com a mesma mensagem', wrong.json?.detail, unknown.json?.detail)`. Se as duas respostas não forem JSON, as duas expressões dão `undefined` e a igualdade passa.
- Cenário de falha: a API passa a responder HTML ou vazio nos dois casos; a verificação de enumeração de utilizadores continua verde.
- Estado: confirmado.
- Recomendação: exigir que o `detail` exista (`typeof ... === 'string'`) antes de comparar.

### L10-21 — Resultado de força bruta calculado e nunca verificado
- Ficheiro: scripts/audit-functional.mjs:110-113
- Área: E2E
- Severidade: baixo
- Descrição concreta: `brutes` recolhe 12 códigos de estado e nunca é usado. Código morto; a verificação real está em L116-118.
- Cenário de falha: nenhum; o teste de força bruta gasta 12 pedidos sem efeito e pode induzir a ideia de que está coberto.
- Estado: confirmado.
- Recomendação: remover ou usar `brutes` numa asserção.

### L10-22 — Testes "recusado" aceitam qualquer código 4xx ou superior, incluindo 500
- Ficheiro: scripts/audit-functional.mjs:189, :191, :193, :297, :302, :426
- Área: E2E
- Severidade: médio
- Descrição concreta: expressões como `zero.status >= 400` aceitam qualquer resposta de erro, inclusive 500. Um erro interno é lido como validação bem-sucedida.
- Cenário de falha: uma regressão que lança exceção na validação de montante zero ou de moeda passa a verde.
- Estado: confirmado.
- Recomendação: exigir o código esperado (400, 404, 409) ou, no mínimo, `>= 400 && < 500`.

### L10-23 — Limiar `< 1000` não detecta pagamento de fatura contado como despesa
- Ficheiro: scripts/audit-functional.mjs:289
- Área: E2E
- Severidade: médio
- Descrição concreta: `check('pagamento da fatura não conta como despesa ...', true, Number(eurRep.expenses) < 1000)`. O pagamento é de 40,00 e as despesas de outubro são da ordem de 200. Contar o pagamento como despesa continua a passar.
- Cenário de falha: a regra que o teste descreve pode regredir sem falhar.
- Estado: confirmado.
- Recomendação: comparar com o valor exato esperado (somatório das compras de outubro, sem o pagamento).

### L10-24 — Expectativa de recorrência contorcida
- Ficheiro: scripts/audit-functional.mjs:389
- Área: E2E
- Severidade: baixo
- Descrição concreta: `check('próximas cobranças geradas', 6, lst.nextCharges.length === 3 ? 6 : lst.nextCharges.length)` aceita 3 ou 6 cobranças. A descrição fala em 6 e o código aceita 3.
- Cenário de falha: a geração passa a produzir 3 cobranças em vez de 6 e o teste continua verde.
- Estado: confirmado.
- Recomendação: escrever o número esperado de forma explícita e corrigir a descrição.

### L10-25 — "Anuladas excluídas" testado só com `spent >= 0`
- Ficheiro: scripts/audit-functional.mjs:501
- Área: E2E
- Severidade: médio
- Descrição concreta: `check('gasto da categoria = despesas ativas (anuladas excluídas)', true, Number(eur.lines[0].spent) >= 0)`. A asserção nunca falha para valores não negativos, por isso não testa a exclusão de anuladas.
- Cenário de falha: o orçamento passa a somar despesas anuladas e o teste continua verde.
- Estado: confirmado.
- Recomendação: comparar `spent` com o valor esperado calculado a partir dos lançamentos criados (secção 3 já tem os valores).

### L10-26 — Inbox: a resolução e a ação inválida são saltadas quando a lista está vazia
- Ficheiro: scripts/audit-functional.mjs:533-540
- Área: E2E
- Severidade: médio
- Descrição concreta: `if (open.length) { ... resolve ...; ação inválida ... }`. Se a lista estiver vazia, as duas verificações não correm e o teste passa.
- Cenário de falha: a Inbox deixa de devolver itens (ou o `run-checks` deixa de os criar) e a resolução nunca é testada.
- Estado: confirmado.
- Recomendação: garantir que existe pelo menos um item (criado pelo próprio teste) e falhar se não existir.

### L10-27 — Teste de injeção CSV não apanha a descrição citada
- Ficheiro: scripts/audit-functional.mjs:557, :572
- Área: E2E | segurança
- Severidade: médio
- Descrição concreta: a descrição `=HYPERLINK("http://x","clica")` tem vírgulas e aspas, por isso um CSV correto a escreve citada (`"=HYPERLINK(""http://x"",""clica"")"`). A regex `/(^|,)=HYPERLINK/` só apanha a forma não citada e não tem efeito sobre a forma que o Excel também interpreta como fórmula.
- Cenário de falha: a exportação deixa de neutralizar fórmulas apenas nos campos citados e o teste continua verde.
- Estado: confirmado (o teste é cego para essa forma); se a exportação neutraliza ou não, não foi verificado.
- Recomendação: usar uma descrição sem vírgulas nem aspas para o caso da fórmula, e um segundo caso citado, e verificar que a célula começa por apóstrofo ou que não começa por `=`, `+`, `-`, `@`.

### L10-28 — `every` sobre lista possivelmente vazia (transferências no CSV simples)
- Ficheiro: scripts/audit-functional.mjs:597-602
- Área: E2E
- Severidade: médio
- Descrição concreta: `trf.every(...)` é verdadeiro para uma lista vazia. A secção 8 não cria nenhuma transferência, por isso `trf` está vazio e a verificação "cada transferência é uma só linha, com destino" passa sem analisar nada.
- Cenário de falha: a exportação do modo simples deixa de incluir o destino das transferências e o teste continua verde.
- Estado: confirmado.
- Recomendação: exigir `trf.length > 0` antes do `every`, ou criar uma transferência nesta secção.

### L10-29 — "Anulada deixa de aparecer" passa se a transação não estiver na lista
- Ficheiro: scripts/audit-functional.mjs:214-215
- Área: E2E
- Severidade: baixo
- Descrição concreta: `list.filter(x => x.id === e1 && x.status !== 'CANCELLED').length` é 0 também quando `e1` não está na lista (`limit=100`, sem filtro de estado).
- Cenário de falha: a listagem deixa de incluir a transação anulada, ou o estado muda de nome, e o teste continua verde.
- Estado: confirmado.
- Recomendação: exigir que `e1` esteja na lista com `status` anulado, em vez de contar a ausência como sucesso.

### L10-30 — Isolamento: "saldo de A inalterado" compara o saldo de A consigo mesmo
- Ficheiro: scripts/audit-functional.mjs:805-809
- Área: E2E | segurança
- Severidade: médio
- Descrição concreta: `Number((await A.get('/finance/accounts')).json.find(...).balance) === (await bal(A, ids.account))`. Os dois lados leem o mesmo saldo logo a seguir, sem nenhum valor guardado antes das tentativas de B. Se B alterar o saldo de A, as duas leituras já mostram o valor alterado e a asserção passa.
- Cenário de falha: uma regressão de isolamento que altera o saldo de A através de B passa a verde.
- Estado: confirmado.
- Recomendação: guardar o saldo de A antes da secção 10 e comparar com esse valor no fim.

### L10-31 — Negativos de isolamento aceitam qualquer 4xx
- Ficheiro: scripts/audit-functional.mjs:712-713 (chamadas em :715-802)
- Área: E2E | segurança
- Severidade: médio
- Descrição concreta: `tryCreate` dá sucesso para qualquer código entre 400 e 499. A isolação devia ser demonstrada por 404 (como no resto da secção 10). Uma validação que devolve 400 por outro motivo passa como "isolamento".
- Cenário de falha: o pedido de B é rejeitado por causa de campo em falta e não pelo isolamento; o teste não distingue as duas causas.
- Estado: confirmado.
- Recomendação: aceitar só 404 (ou 403, se for essa a política) para recursos alheios, e garantir que o corpo é válido para que a rejeição seja só de isolamento.

### L10-32 — Cálculo monetário em `number` e `sort()` lexicográfico nos testes
- Ficheiro: scripts/audit-functional.mjs:42, :197, :207, :210, :321, :645-658
- Área: E2E
- Severidade: baixo
- Descrição concreta: `bal` converte saldos com `Number`; comparações como `money(before - 123.45)` e somas de parcelas fazem aritmética em ponto flutuante. AGENTS.md proíbe `number` em cálculo monetário; os testes usam-no mesmo assim. `parcels.sort()` (L321) ordena como texto, o que só funciona aqui porque os valores têm o mesmo número de casas.
- Cenário de falha: um teste pode falhar ou passar por arredondamento de ponto flutuante, sem relação com o código do produto.
- Estado: confirmado.
- Recomendação: comparar com a representação decimal da API (strings) e usar `sort((a, b) => a - b)`.

### L10-33 — `const eur` sombreia a conta `eur`
- Ficheiro: scripts/audit-functional.mjs:499-500
- Área: E2E
- Severidade: baixo
- Descrição concreta: dentro do bloco 6, `const eur = s.byCurrency.find(...)` esconde a variável `eur` (id da conta EUR, L39) com um objeto de orçamento.
- Cenário de falha: uma alteração futura dentro do bloco usa o objeto em vez do id e o teste falha ou passa sem sentido.
- Estado: confirmado.
- Recomendação: renomear para `eurBudget`.

### L10-34 — `EXPECTED` do E2E silencia 5xx em duas rotas
- Ficheiro: scripts/e2e/run.mjs:34 e :36
- Área: E2E | segurança
- Severidade: médio
- Descrição concreta: `/\/api\/v1\/auth\/me$/` e `/\/reversals$/` não têm filtro de estado HTTP (os outros têm `^4\d\d` ou `4xx` implícito). Qualquer `HTTP 500 .../auth/me` ou `.../reversals` é tratado como esperado e não conta como problema.
- Cenário de falha: o endpoint de reversões devolve 500 em todos os percursos e o E2E continua verde.
- Estado: confirmado.
- Recomendação: restringir a `(401|200|204)` no `auth/me` e a um código esperado no `reversals`, como já se faz nas outras entradas.

### L10-35 — Passo ignorado conta como verificação aprovada
- Ficheiro: scripts/e2e/run.mjs:241-244
- Área: E2E
- Severidade: médio
- Descrição concreta: quando a base não está vazia (`isAdmin` falso), a função imprime "passo ignorado" e faz `return`. `flow` não recebe erro e marca "sem exceções" como verde. Os convites e o acesso do convidado deixam de ser testados sem nenhuma falha.
- Cenário de falha: o E2E corre sobre uma base com dados e reporta sucesso para a secção de família e convites.
- Estado: confirmado.
- Recomendação: registar um `ok(...)` falhado ou um estado "ignorado" separado no resumo; ou exigir a base vazia logo no início.

### L10-36 — Registo fechado fica fechado se falhar antes do `try`
- Ficheiro: scripts/e2e/run.mjs:245-250 (e :315)
- Área: E2E
- Severidade: baixo
- Descrição concreta: `PATCH /instance/registration {open:false}` (L245) corre antes do `try` (L251). Se `openBrowser()` (L250), `guest.goto` ou `b.valueOf` falharem, o `finally` que reabre o registo (L315) nunca corre. Além disso, o `finally` põe `open: true` incondicionalmente (L315), mesmo que o registo estivesse fechado antes.
- Cenário de falha: o Chrome não arranca; a instância de desenvolvimento fica com registo fechado.
- Estado: confirmado.
- Recomendação: mover `openBrowser` para antes do PATCH, ou envolver o PATCH no `try`; guardar o estado anterior e repô-lo.

### L10-37 — E2E só verifica o host, não que a base é descartável
- Ficheiro: scripts/e2e/run.mjs:13-19 (instruções em scripts/e2e/README.md:6-19)
- Área: E2E | segurança
- Severidade: médio
- Descrição concreta: a única guarda é o endereço do servidor. Nada verifica o nome da base, nem se está vazia (a não ser pelo `isAdmin`). O script cria utilizadores, lançamentos e toggles de instância numa base que o README pede que seja "descartável e vazia". Se o servidor local apontar para a base de desenvolvimento com dados reais (AGENTS.md: "Não usar dados pessoais reais em testes"), o script escreve sobre eles.
- Cenário de falha: `pnpm test:e2e` corre contra a base de desenvolvimento habitual, com dados existentes.
- Estado: plausível (depende do que a base de desenvolvimento contém; não verificado).
- Recomendação: recusar a execução se a base não tiver o sufixo `_e2e` ou se já tiver utilizadores, ou exigir variável explícita de confirmação.

### L10-38 — Links de convite e recuperação abertos sem verificar o host
- Ficheiro: scripts/e2e/run.mjs:249-257 e :290-291
- Área: segurança | E2E
- Severidade: baixo
- Descrição concreta: o link do convite e a ligação de recuperação são lidos da página e abertos pelo browser do convidado sem verificar o host. Se a aplicação anunciar um endereço público (configuração de base URL), o teste envia palavras-passe de teste e tokens de recuperação para esse host.
- Cenário de falha: a instância local tem uma base URL pública configurada e o teste envia credenciais e tokens para fora.
- Estado: plausível (a origem do link não foi verificada fora do lote).
- Recomendação: validar que o link tem host local antes de o abrir.

### L10-39 — Verificação de seleção de origem por `!== ''`
- Ficheiro: scripts/e2e/run.mjs:422
- Área: E2E
- Severidade: baixo
- Descrição concreta: `ok('a origem escolhida mantém-se', (await b.valueOf('Pagar a partir de')) !== '')` aceita qualquer valor não vazio. O texto diz "a origem escolhida", que é "Banco Ficticio" (L419).
- Cenário de falha: a origem muda para outra conta e o teste passa.
- Estado: confirmado.
- Recomendação: comparar com o id ou o nome da conta escolhida.

### L10-40 — Focus trap aceita o foco no `body` como "dentro do diálogo"
- Ficheiro: scripts/e2e/run.mjs:528
- Área: E2E
- Severidade: baixo
- Descrição concreta: `document.activeElement === document.body || closest('dialog')` conta como "dentro". Se o foco se perder para o `body`, o teste não o considera fuga.
- Cenário de falha: o diálogo deixa de prender o foco e este cai no `body`; o teste continua verde.
- Estado: confirmado.
- Recomendação: tratar `body` como fuga do diálogo.

### L10-41 — `Page.navigate` sem verificação do erro de navegação
- Ficheiro: scripts/e2e/browser.mjs:131
- Área: E2E
- Severidade: médio
- Descrição concreta: `await send('Page.navigate', { url })` ignora `errorText` da resposta. Se a navegação falhar, a página anterior continua ativa e as asserções seguintes (`has`, `text`) podem passar com conteúdo antigo.
- Cenário de falha: o servidor cai durante o percurso; a verificação de acessibilidade de uma página audita a página anterior e reporta resultados que não lhe pertencem.
- Estado: plausível (a resposta é ignorada, confirmado; o efeito depende de a página anterior conter o texto esperado).
- Recomendação: verificar `errorText` e lançar erro; confirmar a URL final com `location.href`.

### L10-42 — Falha ao arrancar o Chrome deixa perfil temporário e WebSocket sem erro
- Ficheiro: scripts/e2e/browser.mjs:44-52
- Área: E2E
- Severidade: baixo
- Descrição concreta: no ramo `!target` o processo é morto, mas o perfil de `mkdtempSync` (L20) não é removido. O `WebSocket` (L49) não tem `onerror`; se a ligação falhar antes de `onopen`, a promessa de L50-52 nunca resolve e o script fica pendurado.
- Cenário de falha: porta DevTools ocupada; o script bloqueia até ser interrompido e deixa lixo em `/var/folders`.
- Estado: confirmado.
- Recomendação: `ws.onerror` a rejeitar a promessa, e `rmSync` do perfil no ramo de erro.

### L10-43 — Seletor de botões por prefixo, sem unicidade nem visibilidade
- Ficheiro: scripts/e2e/browser.mjs:114 (helper `button`) e :156-160 (`click`)
- Área: E2E
- Severidade: baixo
- Descrição concreta: `button()` usa `nameOf(el).startsWith(text)` e devolve o primeiro elemento, sem verificar que é único nem visível. Um botão escondido ou de outro ecrã pode ser clicado no lugar do pretendido.
- Cenário de falha: `click('Anular')` atinge um botão de outro cartão ou um elemento escondido; a asserção seguinte ainda pode passar.
- Estado: plausível (depende da página; não foi verificado caso a caso).
- Recomendação: exigir correspondência única e visível (ou igualdade de nome) e falhar caso contrário.

### L10-44 — `CHROME_PATH` inválido cai silenciosamente para outro browser
- Ficheiro: scripts/e2e/browser.mjs:9-14 e :18
- Área: E2E
- Severidade: baixo
- Descrição concreta: `CANDIDATES.find(p => p && existsSync(p))` ignora `CHROME_PATH` se não existir e usa o Chrome instalado por omissão, sem aviso. O README (linha 3) diz que `CHROME_PATH` escolhe o browser.
- Cenário de falha: o proprietário aponta `CHROME_PATH` para uma versão de teste; o script usa outro browser e os resultados ficam sem rasto da origem.
- Estado: confirmado.
- Recomendação: se `CHROME_PATH` estiver definido e não existir, falhar com erro explícito.

### L10-45 — Verificação de contraste ignora imagens de fundo e gradientes
- Ficheiro: scripts/e2e/audit.js:40-50 (apenas `backgroundColor`, L43)
- Área: E2E
- Severidade: baixo
- Descrição concreta: `background()` percorre só os ancestrais e lê `backgroundColor`. `background-image` e gradientes são ignorados, por isso o contraste medido pode não ser o desenhado. O README (linhas 29-30) afirma verificar "o contraste do texto realmente desenhado".
- Cenário de falha: texto sobre gradiente escuro com contraste insuficiente passa pela verificação.
- Estado: plausível (depende de a interface usar imagens de fundo nos textos verificados).
- Recomendação: registar explicitamente a limitação no README ou tratar elementos com `background-image` como "não medido".

### L10-46 — `coverage-by-module.mjs`: profundidade inválida e linhas sem total consistente
- Ficheiro: scripts/coverage-by-module.mjs:14, :23, :25, :52
- Área: scripts
- Severidade: baixo
- Descrição concreta: `Number(depthArg)` não é validado; `NaN` faz `slice(0, NaN)` devolver lista vazia e todos os ficheiros caem em "(raiz de src)". Ficheiros sem `/src/` são ignorados (L23) mas o total final (L52) vem de `summary.total`, por isso as linhas da tabela e o total podem não somar.
- Cenário de falha: `node scripts/coverage-by-module.mjs cov.json x` produz uma única linha enganadora.
- Estado: confirmado.
- Recomendação: validar `depth` como inteiro positivo e calcular o total a partir das linhas, ou assinalar os ficheiros ignorados.


### Lote 11 — achados do subagente


Código lido: worktree read-only de origin/main 8c52a256 em /private/tmp/claude-501/s/502352997080/scratchpad/wt-main. Os 24 ficheiros da lista foram lidos por inteiro. Não foram corridos testes, smoke, backup nem E2E. As verificações feitas foram greps no worktree.

### L11-01 — Smoke de análise dá como verificado um campo ausente quando a API devolve erro
- Ficheiro: scripts/smoke-test-analysis.sh:131-132
- Área: smoke
- Severidade: alto
- Descrição concreta: as duas asserções "sem leituras não inventa efeito de consumo/preço" esperam a string vazia. A função `jqv` deste script devolve `''` quando o valor é `undefined` ou `null`. Se `GET /finance/bills/$BILL_NO_READ_ID/variance` devolver um JSON de erro (404, 500 com corpo JSON), `o.consumptionEffect` é `undefined`, o resultado é `''` e a asserção passa. Só uma resposta que não seja JSON dá `ERRO_JSON` e falha.
- Cenário de falha concreto: a rota de variação regride e responde 500 com `{"message": ...}`. Os dois checks ficam verdes e o smoke sai com 0 se as outras verificações também passarem. Um smoke que devia falhar com a API em erro passa.
- Estado: confirmado (linhas 131-132 lidas; definição de `jqv` na linha 39).
- Recomendação: exigir o código HTTP (201/200) antes de ler o campo, ou comparar com um valor explícito `null` apenas quando a resposta for 200 e o JSON contiver a chave. Não aceitar `''` como "ausente" sem verificar o status.

### L11-02 — Asserções de isolamento passam vazias quando a conta ou o cartão não foram criados
- Ficheiro: scripts/smoke-test-account-card-management.sh:45-46, 69-71, 73, 76, 89-91
- Área: smoke
- Severidade: alto
- Descrição concreta: `ACC` (linha 45) e `CARD` (linha 76) vêm de `jqv o.id` sem verificar o status da criação. Se a criação falhar, `ACC`/`CARD` ficam vazios e os pedidos seguintes vão para `/finance/accounts/` ou `/finance/cards//archive` (sem id). Na linha 73, `o.filter(a=>a.id==='')` devolve 0, que é exatamente o valor esperado por "B não vê contas de A". As asserções de isolamento (404 em PATCH/archive/reactivate, linhas 69-71, 89-91) não confirmam que o recurso existe, por isso podem passar por a rota não existir. A AGENTS exige testes negativos de isolamento; estes podem ficar verdes sem o recurso ter sido criado.
- Cenário de falha concreto: a API recusa `POST /accounts` (por exemplo por uma regressão de validação). `ACC` fica vazio. "B não vê contas de A" passa com 0, e "B não edita" passa se a rota sem id responder 404. A isolação parece verificada sem a conta de A existir.
- Estado: confirmado para a linha 73 (a lógica do filtro com id vazio dá 0). A resposta 404 das rotas sem id é plausível (inferida de como o NestJS trata rotas sem parâmetro), não verificada.
- Recomendação: antes das asserções de isolamento, verificar `CODE` 201 da criação e que `ACC`/`CARD` não estão vazios (`[[ -n "$ACC" ]] || { fail; exit 1; }`). Confirmar também que o recurso de B recebe 404 com o id de A válido.

### L11-03 — Smoke scripts criam utilizadores e households em qualquer API passada por argumento
- Ficheiro: scripts/smoke-test-account-card-management.sh:6-7, 11 ; scripts/smoke-test-analysis.sh:12, 46-48
- Área: smoke | segurança
- Severidade: médio
- Descrição concreta: os dois scripts aceitam o alvo como primeiro argumento (`API="${1:-http://127.0.0.1:3333}/api/v1"`) e registam utilizadores e casas (`/auth/register`) sem confirmar o alvo. O aviso "usar uma base descartável" existe apenas num comentário do script de cartões (linha 6). O script de análise não tem aviso nenhum. O padrão por defeito é local, o que está certo, mas nada impede um argumento apontar para outro host.
- Cenário de falha concreto: `scripts/smoke-test-analysis.sh https://erp.exemplo` (ou o IP do servidor de produção) cria uma casa e dezenas de fornecedores, faturas e divergências reais, sem nenhuma pergunta de confirmação.
- Estado: confirmado (linhas lidas).
- Recomendação: recusar hosts que não sejam `127.0.0.1`, `localhost` ou `.localhost`, a não ser com uma variável explícita de confirmação. Pôr o aviso de base descartável também no script de análise.

### L11-04 — Registo não verificado no smoke de análise
- Ficheiro: scripts/smoke-test-analysis.sh:47-48
- Área: smoke
- Severidade: baixo
- Descrição concreta: o `curl` de `/auth/register` descarta o corpo e não verifica o código HTTP. O script de cartões verifica o registo com `check "registo A" 201` (linhas 39-40). Aqui, se o registo falhar, todas as chamadas seguintes ficam sem sessão e o erro aparece como uma cascata de FAIL sem causa clara.
- Estado: confirmado.
- Recomendação: capturar o código com `-w '%{http_code}'` e usar `check` como no outro script.

### L11-05 — Soma monetária em JavaScript float no smoke de análise
- Ficheiro: scripts/smoke-test-analysis.sh:106-110
- Área: smoke | i18n (regras monetárias)
- Severidade: baixo
- Descrição concreta: `const c=$CONS, p=$PRICE, t=$TAX;` e `(c+p+t).toFixed(6)` somam valores monetários com `number` de JavaScript. A AGENTS proíbe `float`/`number` para cálculo monetário. Como é um teste, o risco é pequeno, mas a regra é absoluta e a soma usada para confirmar a decomposição depende de aritmética binária.
- Estado: confirmado.
- Recomendação: comparar com aritmética decimal (por exemplo, somar inteiros em centésimos ou em micro-unidades como string) ou aceitar a diferença apenas com tolerância explícita de 1e-6 e documentá-la.

### L11-06 — Variável morta no smoke de análise
- Ficheiro: scripts/smoke-test-analysis.sh:67
- Área: smoke
- Severidade: baixo
- Descrição concreta: `BILL_PREV_ID` é atribuído e nunca usado (o grep do ficheiro só o encontra nesta linha). A fatura anterior é necessária para o histórico, mas o id não é.
- Estado: confirmado (grep: uma única ocorrência).
- Recomendação: remover a atribuição e deixar só o `POST /bills`, ou usar o id para verificar a criação.

### L11-07 — Padrão de «placeholder» não ancorado: valores reais são desculpados
- Ficheiro: scripts/secret-scan.sh:139 e 161
- Área: segurança
- Severidade: médio
- Descrição concreta: `placeholder='example|placeholder|changeme|CHANGE_ME|your[_-]|xxx|<.*>|dummy|fake|sample|redacted'` não tem âncoras e é aplicado ao valor inteiro (`excused()` linha 161). Qualquer valor que contenha essas subcadeias fica sem achado, independentemente do resto do valor. Um segredo aleatório de 12 ou mais caracteres que contenha «fake», «xxx» ou «sample» é ignorado. O teste `leaves references...` só cobre os casos óbvios.
- Cenário de falha concreto: `password = "Kq9fakeXz2LmRt8Wp"` (valor real com a subcadeia «fake») não gera achado, e o commit segue.
- Estado: confirmado (linhas 139 e 161 lidas). A colisão real depende do valor, por isso o impacto é plausível e não reproduzido.
- Recomendação: ancorar o padrão ao valor inteiro (`^(…)$`) ou testar só os prefixos conhecidos de placeholder, e manter «fake» e «dummy» como exceção explícita de valor completo, não de subcadeia.

### L11-08 — A verificação lê a árvore de trabalho, não o que vai ser commitado
- Ficheiro: scripts/secret-scan.sh:9 (declaração) e 36 (`git ls-files`), 125, 197-206 (greps sobre `${filtered[@]}`, ficheiros da árvore)
- Área: scripts | segurança
- Severidade: médio
- Descrição concreta: o script é um gate «antes de commit», mas lista os ficheiros com `git ls-files` (índice) e lê o conteúdo da árvore de trabalho. A linha 9 documenta isto («não o que está em staging»). Se um segredo estiver em staging e for apagado da árvore antes do commit, a verificação passa e o commit leva o segredo.
- Cenário de falha concreto: `git add config.ts` com `password = "…"`; depois edita-se o ficheiro para remover o valor sem `git add` de novo; `secret-scan.sh` dá limpo; `git commit` grava a versão com o segredo.
- Estado: confirmado (a linha 9 documenta o comportamento; a sequência é consequência direta do uso de `ls-files` e da leitura da árvore).
- Recomendação: ler o conteúdo do índice com `git show :<caminho>` (ou `git diff --cached`) para o modo pré-commit, ou recusar com aviso quando houver diferenças entre índice e árvore nos ficheiros verificados.

### L11-09 — O próprio script e a política ficam fora da verificação
- Ficheiro: scripts/secret-scan.sh:61-62
- Área: scripts | segurança
- Severidade: baixo
- Descrição concreta: `scripts/secret-scan.sh` e `docs/security/03-secrets-policy.md` são excluídos por nome exato. Um segredo colado num destes dois ficheiros não é detetado.
- Estado: confirmado. Risco baixo, porque os dois ficheiros são revistos à mão.
- Recomendação: manter a exclusão só para os padrões do próprio script (por exemplo, verificar as linhas sem as strings de padrão) em vez de excluir o ficheiro inteiro.

### L11-10 — Segredo curto entre aspas não é detetado
- Ficheiro: scripts/secret-scan.sh:200
- Área: segurança
- Severidade: baixo
- Descrição concreta: a forma entre aspas exige `[^"'$\{[:space:]]{12,}`. Um valor de 11 caracteres ou menos (`password: "hunter2"`, `secret = 'abc123xyz'`) não gera achado. A forma de URL (linha 197) não tem este limite.
- Estado: confirmado.
- Recomendação: baixar o limite (por exemplo para 6) para as chaves com nomes de segredo explícitos, mantendo a exclusão de referências.

### L11-11 — Teste de dependências de release não apanha imports com aspas duplas
- Ficheiro: scripts/release/ci-workflow.test.mjs:98-99
- Área: testes
- Severidade: médio
- Descrição concreta: a expressão `/^(?:import\b[^;]*?\bfrom|import)\s+'([^']+)';/gms` só reconhece imports com aspas simples e terminados em `;`. Um `import x from "yaml";` ou `import 'x'` sem ponto e vírgula em `scripts/release/*.mjs` passa a verificação, que devia impedir dependências que exigem instalação no passo sem install. Também não cobre `import(...)` dinâmico nem `require`.
- Cenário de falha concreto: um script de release novo com `import { parse } from "yaml"` entra no CI sem o passo de instalação, e o teste continua verde.
- Estado: confirmado (regex lida). Nenhum ficheiro atual usa aspas duplas (grep sem resultados), por isso o teste hoje passa mas não consegue falhar para esta forma.
- Recomendação: aceitar `['"]` e o fim sem `;`, e acrescentar `import(` e `require(`. Acrescentar um caso de teste que confirme que a forma com aspas duplas é apanhada.

### L11-12 — Asserção duplicada na verificação de concorrência
- Ficheiro: scripts/release/ci-workflow.test.mjs:41-42
- Área: testes
- Severidade: baixo
- Descrição concreta: a linha 41 já conta as ocorrências de `concurrency:` e exige exatamente uma. A linha 42 (`workflow.includes('concurrency:')`) repete a verificação e não acrescenta nada.
- Estado: confirmado.
- Recomendação: remover a linha 42.

### L11-13 — Verificação de «nenhum passo engole falhas» só olha para RUN em maiúsculas
- Ficheiro: deploy/Dockerfile.api (alvo do teste em scripts/release/api-image.test.mjs:24)
- Área: testes | scripts
- Severidade: médio
- Descrição concreta: `instructions.filter((line) => line.startsWith('RUN') && …)` só apanha `RUN` em maiúsculas. No Dockerfile as instruções não distinguem maiúsculas de minúsculas, por isso `run apt-get ... || true` não é apanhado. A expressão também só procura `|| true` e `|| :`; `|| exit 0`, `|| echo` e `; true` ficam de fora.
- Cenário de falha concreto: um passo novo escrito em minúsculas e com `|| exit 0` engole a falha de instalação de dependências. O teste «no step of the API image swallows a failure» continua verde.
- Estado: plausível (a semântica sem distinção de maiúsculas é do Docker; o grep do ficheiro atual não encontrou nenhuma instrução `run`/`from` em minúsculas, o que só mostra que o caso não existe hoje).
- Recomendação: comparar com `line.toUpperCase().startsWith('RUN')` e alargar a procura a `|| exit`, `|| echo` e `; true`, ou exigir que nenhum `RUN` contenha `||` sem justificação explícita.

### L11-14 — Teste de «sem instalação» só verifica o código de saída
- Ficheiro: scripts/release/api-image.test.mjs:67-69
- Área: testes
- Severidade: baixo
- Descrição concreta: `assert.equal(check([]).status, 1)` aceita qualquer erro com código 1 (um crash do script, um `ENOENT` ou um erro de sintaxe). Os outros casos deste ficheiro verificam `stderr` (linha 64).
- Estado: confirmado.
- Recomendação: exigir também uma mensagem específica no `stderr`.

### L11-15 — `assert.throws` sem mensagem aceita qualquer exceção
- Ficheiro: scripts/release/lib.test.mjs:11, 42, 50, 51, 106
- Área: testes
- Severidade: baixo
- Descrição concreta: `assert.throws(() => …, undefined, bad)` (linha 42) aceita qualquer exceção, incluindo um `TypeError` de um refactor. As linhas 11, 50, 51 e 106 não têm mensagem nem tipo. A linha 42 é a que testa as formas recusadas do canal; um erro não relacionado faria o teste passar.
- Cenário de falha concreto: `channelOf` deixa de aceitar `0.3.0-beta.1` e lança `ReferenceError` por uma variável mal escrita; o teste «recusa formas fora do contrato» passa para todas as formas recusadas.
- Estado: confirmado.
- Recomendação: indicar a mensagem esperada (`/Pré-lançamento não suportado|Metadado de build/`) em cada `assert.throws`.

### L11-16 — Atualização de versão parcial e regex sobre a primeira ocorrência
- Ficheiro: scripts/release/packages.mjs:12-19 (regex na linha 16)
- Área: scripts
- Severidade: baixo
- Descrição concreta: `writePackageVersion` escreve cada ficheiro logo a seguir a ler e alterar, sem transação. Se o terceiro ficheiro falhar (o `throw` da linha 17), os dois primeiros já ficaram com a nova versão. A regex da linha 16 também substitui só a primeira ocorrência de `"version":`, que não é necessariamente a chave de topo do `package.json`.
- Cenário de falha concreto: `apps/backup-agent/package.json` sem o campo, `set-version.mjs 0.4.0-beta.1` atualiza raiz, api e web e depois sai com erro. O repositório fica com versões mistas até alguém correr `check.mjs`.
- Estado: confirmado na leitura do código (o efeito parcial é certo); a colisão da primeira ocorrência é plausível.
- Recomendação: primeiro validar todos os ficheiros e só depois escrever, e usar `JSON.parse`/`JSON.stringify` (ou a regex ancorada ao campo de topo) em vez de substituição de texto.

### L11-17 — `notes.mjs` sem tratamento de erro, ao contrário dos outros scripts de release
- Ficheiro: scripts/release/notes.mjs:9-11
- Área: scripts
- Severidade: baixo
- Descrição concreta: `channelOf(version)` lança exceção para uma versão inválida ou para `process.argv[2]` vazio, e o script não tem `try/catch`. O resultado é um stack trace do Node. `manifest.mjs` e `set-version.mjs` apanham o erro e imprimem `✖ mensagem`.
- Estado: confirmado.
- Recomendação: envolver em `try/catch`, imprimir a mensagem e sair com código 1, como os outros dois.

### L11-18 — Guarda de execução direta falha em silêncio quando o script é chamado por um link simbólico
- Ficheiro: scripts/i18n/check-hardcoded-text.mjs:171-173
- Área: scripts | i18n
- Severidade: médio
- Descrição concreta: `if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)` compara o URL do módulo com o caminho dado na linha de comandos. Quando o script é chamado através de um caminho com link simbólico, `import.meta.url` tem o caminho real e a comparação é falsa. Nesse caso `main` não corre, não há saída e o processo sai com código 0. Num gate de CI isto é uma passagem silenciosa.
- Cenário de falha concreto: um hook ou um workflow chama `node ./lint/check-hardcoded-text.mjs web`, onde `lint` é um link simbólico para `scripts/i18n`. O processo não imprime nada e sai com 0, mesmo com texto fixo em português.
- Estado: plausível (depende do Node resolver o link no `import.meta.url`, que é o comportamento por omissão; não reproduzido).
- Recomendação: comparar com `realpathSync(process.argv[1])` ou usar o padrão habitual `fileURLToPath(import.meta.url) === realpathSync(process.argv[1])`, e sair com erro se o argumento de área estiver em falta.

### L11-19 — Palavras inglesas em minúsculas dão falsos positivos de «português»
- Ficheiro: scripts/i18n/check-hardcoded-text.mjs:44 (e uso em 48)
- Área: i18n
- Severidade: médio
- Descrição concreta: `PT_CONTRACTIONS = /\b(do|da|dos|das|ao|aos|entre|sobre|desde)\b/` não exige contexto. `do` é uma palavra inglesa comum em minúsculas. Um texto como `"Nothing to do here"` ou `"Failed to do it"` dá `looksPortuguese` = true e aparece como achado de texto fixo. A regra «só em minúsculas» do comentário (linha 42) não impede isto, porque o problema é a própria palavra em minúsculas. Os testes (linhas 46-49) não cobrem `do`.
- Cenário de falha concreto: quando a fase 2 ligar o gate ao CI, mensagens de erro em inglês com «to do» falham o build sem serem texto português.
- Estado: confirmado (regex lida; a deteção é determinística para qualquer string com `do` minúsculo como palavra).
- Recomendação: retirar `do`, `da`, `ao` das contrações ou exigir pares típicos do português (`do ` seguido de um substantivo não é decidível); acrescentar um teste com `Nothing to do here` que espere `false`.

### L11-20 — Teste de skills verifica a origem QA-001 em «alguma» secção, não em todas
- Ficheiro: scripts/release/skills.test.mjs:102
- Área: testes
- Severidade: baixo
- Descrição concreta: `if (!sections.some((s) => /^QA-001:/m.test(s)))` aceita um ficheiro de classes em que só uma secção indica a origem. Para os papéis «Prevenir», «Detetar» e «Rever» (linhas 103-107) a verificação é feita por secção (`for (const section of sections)`). A inconsistência deixa passar classes com secções sem origem.
- Estado: confirmado.
- Recomendação: exigir a origem em cada secção de padrão, como já se faz para os papéis.

### L11-21 — Testes de «socket» e «nunca pronto» só exigem código de saída diferente de zero
- Ficheiro: scripts/release/restore-readiness.test.mjs:50-53 e 55-58
- Área: testes
- Severidade: médio
- Descrição concreta: os dois testes (`socket` e `never`) fazem só `assert.notEqual(r.status, 0)`. Um erro não relacionado (o `source` de `deploy/scripts/lib.sh` falha, a função não existe, um `set -u` dispara antes de chegar ao `pg_isready`) também dá código diferente de zero e o teste passa. Só o teste `tcp` (linhas 44-48) confirma que a função chegou a consultar o servidor. Este ficheiro é a guarda do CON-017.
- Cenário de falha concreto: uma refatoração de `wait_pg_ready` que aceita readiness só pelo socket, mas que falha antes com outro erro, deixa os testes `socket` verdes.
- Estado: confirmado.
- Recomendação: nos casos `socket` e `never`, exigir no `log` a chamada `pg_isready -h 127.0.0.1` e a mensagem de timeout, ou um código de saída específico da função.

### L11-22 — Cookie jar substituído em vez de acumulado
- Ficheiro: scripts/lib/client.mjs:13-14
- Área: testes | scripts
- Severidade: baixo
- Descrição concreta: `cookie = set.map(...).join('; ')` substitui todo o jar pelos cookies da última resposta. Um cookie definido antes e não repetido na resposta seguinte perde-se. Um `Set-Cookie` com `Max-Age=0` deixa `nome=` no jar, em vez de o remover.
- Cenário de falha concreto: uma resposta que só devolve o cookie de sessão apaga um cookie de CSRF definido antes; os pedidos seguintes falham com 403 e o smoke marca falhas que não são do produto.
- Estado: plausível (efeito derivado da lógica; não reproduzido com a API).
- Recomendação: indexar o jar por nome, atualizar só os cookies recebidos e remover os que tenham `Max-Age=0` ou data passada.

### L11-23 — `check` compara por `JSON.stringify`, o que deixa passar `undefined` e `NaN`
- Ficheiro: scripts/lib/client.mjs:45-47
- Área: testes
- Severidade: baixo
- Descrição concreta: `JSON.stringify(undefined) === JSON.stringify(undefined)` é verdadeiro, por isso `check(label, undefined, obj.campoInexistente)` passa. `NaN` e `null` também são iguais (ambos viram `null`). Não há uso visível destes casos nos scripts lidos, mas a função é a base de todos os smoke.
- Estado: confirmado na semântica de `JSON.stringify`.
- Recomendação: comparar com `Object.is` após normalizar, ou recusar `undefined` em `expected` com um erro explícito.

### L11-24 — Pedidos sem timeout no cliente de smoke
- Ficheiro: scripts/lib/client.mjs:7-12
- Área: scripts
- Severidade: baixo
- Descrição concreta: `fetch` não tem `AbortSignal`. Uma API que aceite a ligação e não responda deixa o smoke parado indefinidamente. A análise de smoke não tem `timeout` do lado do shell, e o cliente também não.
- Estado: confirmado (ausência no código lido).
- Recomendação: `signal: AbortSignal.timeout(…)` com um valor explícito e uma falha clara.

### L11-25 — Helper `money` usa `Number` para formatar valores monetários
- Ficheiro: scripts/lib/client.mjs:62
- Área: i18n (regras monetárias) | testes
- Severidade: baixo
- Descrição concreta: `money = (v) => Number(v).toFixed(2)` converte para `number`. Para valores com mais de 15 dígitos significativos o arredondamento altera o valor. A regra da AGENTS proíbe `number` para cálculo monetário; aqui é formatação de teste, por isso o risco é pequeno.
- Estado: confirmado.
- Recomendação: formatar a partir da string decimal (ajustando casas decimais sem passar por `Number`), ou documentar que o helper só é usado para valores de teste pequenos.

### L11-26 — Nome enganador `dev0` no teste de manifesto
- Ficheiro: scripts/release/lib.test.mjs:83
- Área: outra (nomes)
- Severidade: baixo
- Descrição concreta: `const dev0 = () => buildManifest(…).releaseUrl` devolve uma URL de release, mas o nome sugere uma versão ou um índice de desenvolvimento. É usado na linha 90 para comparar a URL do canal development.
- Estado: confirmado.
- Recomendação: renomear para `developmentReleaseUrl` e inlinar se for usado uma vez.

### L11-27 — Limites diferentes para `buildNumber` entre `developmentVersion` e `buildManifest`
- Ficheiro: scripts/release/lib.mjs:80 e 108
- Área: scripts
- Severidade: baixo
- Descrição concreta: `developmentVersion` aceita `buildNumber >= 0` (linha 80), mas `buildManifest` exige `>= 1` (linha 108). Uma build com número 0 gera uma versão `-alpha.0` que o manifesto recusa. O erro só aparece depois de a versão ter sido construída.
- Estado: confirmado.
- Recomendação: usar o mesmo limite nas duas funções (o mais provável é `>= 1`, que é o que o manifesto precisa).

### L11-28 — Teste da versão do filtro de escrita aceita prefixos
- Ficheiro: scripts/release/nginx-config.test.mjs:129
- Área: testes
- Severidade: baixo
- Descrição concreta: `new RegExp(`erp-write-rule ${WRITE_RULE.version}`)` aplicado a `verify.sh` com versão `2` também casa `erp-write-rule 20`, `erp-write-rule 21`, etc. Um `verify.sh` com a versão errada mas com prefixo igual passa.
- Estado: plausível (regex sem âncora de fim; o efeito depende de existirem versões com o mesmo prefixo).
- Recomendação: acrescentar `(?!\d)` ou `\b` após o número.

### L11-29 — Asserções de valores decimais formatados presas à serialização da API
- Ficheiro: scripts/smoke-test-account-card-management.sh:58, 82, 83, 94
- Área: smoke | testes
- Severidade: baixo
- Descrição concreta: os valores esperados são `"90.000000"`, `"80.000000"`, `"820.000000"`, `"0.000000"`. Estas asserções dependem do número de casas com que a API serializa os decimais. Uma mudança de formatação (por exemplo, duas casas) falha o smoke sem ser uma regressão de cálculo. O script de análise usa o mesmo padrão (`"23.500000"`, linhas 89, 145).
- Estado: confirmado (strings lidas). Impacto de manutenção, não de segurança.
- Recomendação: comparar valores numericamente (com um helper decimal que normalize as casas) e não pela string.

### L11-30 — Teste do modo de verificação de segredos não cobre `--all` nem o conteúdo em staging
- Ficheiro: scripts/release/secret-scan.test.mjs:17-29 (helper `scan`, sem argumentos além do script)
- Área: testes
- Severidade: baixo
- Descrição concreta: o helper `scan` corre sempre o script sem argumentos. O ramo `--all` (scripts/secret-scan.sh:37-38) e a diferença entre índice e árvore (L11-08) não têm nenhum teste. Por isso o comportamento documentado da linha 9 não é verificado.
- Estado: confirmado (ausência de casos no ficheiro).
- Recomendação: acrescentar um caso com `--all` fora de um repositório e um caso com um segredo em staging, removido da árvore, que espere achado.

---

Contagem: alto 2 · médio 8 · baixo 20 · crítico 0 (total 30).

Ficheiros lidos por inteiro: os 24 da lista.


### Lote 12 — achados do subagente


Base: worktree read-only de origin/main 8c52a256 em /private/tmp/claude-501/s/502352997080/scratchpad/wt-main.
Método: leitura estática. Nada foi executado (sem testes, smoke, backup, restauro nem E2E).
Ficheiros da lista lidos por inteiro: 13/13. Consultados também, para confirmar factos: scripts/lib/client.mjs (lido por inteiro), apps/api/src/main.ts (linha 36), e os @Controller/@Patch/@Post dos módulos (grep).

Nota transversal: vários achados de scripts .sh (L12-01, L12-04) dependem de rotas que não existem na API atual. Os valores de `ids` vazios que daí resultam são a causa de vários dos achados de isolamento (L12-14, L12-18).

---

### L12-01 — Scripts bash chamam rotas sem o prefixo finance/ (404 em quase todas as chamadas)
- Ficheiro: scripts/smoke-test-investments.sh:43 (também smoke-test-import.sh:46,48,72,85; smoke-test-categorization.sh:26,35,45; smoke-test-import-brazil.sh:28,30,44; smoke-test-e2e-multicurrency.sh:32,38,69,93,121; smoke-test-transfer-pairing.sh:22,47,56)
- Área: scripts
- Severidade: alto
- Descrição: os controllers financeiros têm prefixo `finance/` (p.ex. `@Controller('finance/accounts')` em apps/api/src/modules/finance/accounts, `finance/investments` linha 55, `finance/categorization/rules` linha 26, `finance/transfers` linha 29, `finance/exchange-rates` linha 21). Não existe controller na raiz para accounts, imports, categories, transactions, exchange-rates, transfers, categorization ou investments. O único prefixo global é `api/v1` (apps/api/src/main.ts:36) e não há alias de compatibilidade. Os scripts .sh chamam `/accounts`, `/imports`, `/categories/flat`, `/transactions/transfer`, `/transfers/pair`, `/exchange-rates`, `/categorization/rules` e `/investments/*` sem `/finance`. Os .mjs usam `/finance/...` e não são afetados.
- Cenário de falha: `POST /accounts` devolve 404; o `jqv` devolve vazio; IDs ficam vazios e todas as checks seguintes falham. Estes scripts nunca passam contra a API atual.
- Estado: confirmado (grep dos controllers e de main.ts).
- Recomendação: usar `/api/v1/finance/...` nos seis scripts; um único ponto de definição dos caminhos evita a divergência entre scripts.

### L12-02 — Cobertura de isolamento nunca passa: chaves de BY_PATH sem finance/
- Ficheiro: scripts/smoke-test-isolation.mjs:40, 335, 421, 432
- Área: testes
- Severidade: alto
- Descrição: o inventário gera `path = '/' + [c[1], m[2]]` (linha 40) a partir do `@Controller`, logo as rotas financeiras ficam `GET /finance/accounts/:id`. As chaves de BY_PATH são `'GET /accounts/:id'` (linha 335) e assim em quase todas as entradas (bills, cards, transactions, recurring, etc.). `withIds` (linha 417) passa a ter chaves com `finance/` sem entrada em BY_PATH: a check das linhas 418-422 lista-as todas como não cobertas. A check da linha 432 lista as chaves de BY_PATH como "rotas que já não existem".
- Cenário de falha: a execução termina sempre com FAIL na cobertura, mesmo com as secções 2-5 corretas. O sinal fica ilegível e uma rota nova que devia estar coberta não se distingue de um desalinhamento de nome.
- Estado: confirmado por leitura estática (linhas 40, 335, 421, 432 e os controllers `finance/...`); não executado.
- Recomendação: normalizar as chaves com o mesmo prefixo do inventário (ou gerar BY_PATH a partir do mesmo caminho) e confirmar a cobertura.

### L12-03 — null-patch: o cabeçalho promete recusa 4xx dos campos obrigatórios e o código não verifica
- Ficheiro: scripts/smoke-test-null-patch.mjs:1-2, 118-124
- Área: smoke
- Severidade: alto
- Descrição: o cabeçalho diz "A required field must be refused with 4xx". O ciclo só guarda `r.status >= 500` (linha 121) e considera "rota existe" qualquer estado diferente de 404 (linhas 122 e 124). Nenhum campo obrigatório é verificado quanto a 4xx. `reached` aceita também 401, 400 ou 403.
- Cenário de falha: um PATCH que deixe um campo obrigatório a null (ex.: nome) responde 200 e a check "sem 5xx" continua verde.
- Estado: confirmado.
- Recomendação: manter por rota a lista de campos obrigatórios e exigir 4xx para eles; a check "a rota existe" deve exigir um código específico, não qualquer não-404.

### L12-04 — transfer-pairing: resposta não-JSON conta como par confirmado
- Ficheiro: scripts/smoke-test-transfer-pairing.sh:58-61 (definição de jqv na linha 16)
- Área: testes
- Severidade: alto
- Descrição: `jqv` imprime a string `ERRO_JSON` quando o corpo não é JSON (linha 16). As checks das linhas 59 e 61 usam `[[ -n "$T1" ]]`, verdadeiro para `ERRO_JSON`. A confirmação de um par passa com uma resposta 500 em texto simples. Não se verifica o código HTTP.
- Cenário de falha: POST /transfers/pair devolve 500 com corpo não JSON → "par claro confirmado: 1" e "par BRL/EUR confirmado: 1" passam. Além disso o caminho está errado (L12-01: `/transfers/pair` na raiz).
- Estado: confirmado.
- Recomendação: usar `code()` para exigir 201 e nunca testar com `-n` a saída de jqv.

### L12-05 — import-brazil: secção 5 (relatório mensal) sem nenhuma asserção
- Ficheiro: scripts/smoke-test-import-brazil.sh:83-85
- Área: smoke
- Severidade: alto
- Descrição: a secção está anunciada como "Relatório mensal de outubro" mas só faz `echo "   $R" | cut -c1-400`. Não há check. Um 500 ou totais errados não mudam o código de saída.
- Cenário de falha: GET /finance/reports/monthly devolve 500 → o script termina com código 0.
- Estado: confirmado.
- Recomendação: exigir HTTP 200 e os totais por moeda esperados, ou retirar a secção do cabeçalho.

### L12-06 — isolation: 4xx/5xx no confirm de importação não é contabilizado
- Ficheiro: scripts/smoke-test-isolation.mjs:709-711 e 740-741
- Área: testes
- Severidade: médio
- Descrição: `if (res.status < 300 && res.json.imported !== 0)` só falha com 2xx e imported diferente de 0. Um 4xx ou 5xx (inclusive um 500 causado por dados alheios) não gera falha. Em `reference()` (linha 482) o mesmo caso é tratado corretamente, por isso a inconsistência é real.
- Cenário de falha: um confirm com linha alheia que dá 500 passa sem falhar; uma regressão de crash no isolamento fica escondida.
- Estado: confirmado.
- Recomendação: aceitar só [400, 403, 404, 409] (ou 2xx com imported 0), como em `reference()`.

### L12-07 — isolation: probe conta–instituição é saltada em silêncio
- Ficheiro: scripts/smoke-test-isolation.mjs:82, 539-544
- Área: testes
- Severidade: médio
- Descrição: `w.institution` vem de `institutionId ?? null` (linha 82). Se for null, a probe "conta com instituição" (linha 539) é omitida sem linha de saída nem check. Contraria "Se um passo foi ignorado, di-lo" e o critério de isolamento real.
- Cenário de falha: o campo não vem preenchido, o endpoint nunca é testado e o relatório continua verde.
- Estado: confirmado (a omissão silenciosa está no código; se o campo vem null na prática, não verifiquei).
- Recomendação: imprimir "saltado" ou falhar; criar a instituição explicitamente e afirmar o seu id.

### L12-08 — isolation: rotas de membros, convites e ajustes testadas só com ids inexistentes
- Ficheiro: scripts/smoke-test-isolation.mjs:370, 388, 397-398
- Área: testes
- Severidade: médio
- Descrição: `POST /bills/:id/adjustments/:adjustmentId/revoke`, `POST /invites/:id/revoke`, `PATCH /members/:id` e `POST /members/:id/revoke` usam NIL em vez de um recurso de A. Qualquer resposta a um id inexistente é 404: não se distingue "B não pode revogar o convite de A" de "o convite não existe". A única verificação com um membro real de A (linhas 826-829) está atrás do gate de administrador da instância (linha 820) e só corre numa base vazia.
- Cenário de falha: um bug que deixe B revogar o convite ou o membro de A passa numa base com dados.
- Estado: confirmado.
- Recomendação: criar convite, membro e ajuste em A e atacá-los com esses ids, fora do gate da linha 820.

### L12-09 — isolation: "a outra sessão termina" passa sem a outra sessão existir
- Ficheiro: scripts/smoke-test-isolation.mjs:938-949
- Área: testes
- Severidade: médio
- Descrição: o login de `second` (linha 939) não é verificado. A check das linhas 945-949 espera `[401, 200]`. Um cliente sem sessão também responde 401 em /auth/me. Se o login falhar (palavra-passe, 429, erro de rede), a check passa sem testar nada.
- Cenário de falha: o login de `second` falha por qualquer razão e "a outra sessão termina" fica verde.
- Estado: confirmado.
- Recomendação: afirmar o 200 do login antes de usar `second`.

### L12-10 — Secções saltadas não alteram o código de saída
- Ficheiro: scripts/smoke-test-isolation.mjs:820-821; scripts/smoke-test-people.mjs:53-56; scripts/lib/client.mjs:55-57
- Área: testes
- Severidade: médio
- Descrição: `done()` faz `process.exit(failures.length ? 1 : 0)`. Numa base não vazia, isolation salta as secções 6-10 (papéis, reset, limite) e people salta 2-3, com uma única linha impressa. O resultado é "0 falhas" e código 0. Além disso, a mensagem da linha 821 diz "a base não estava vazia" mesmo quando o próprio GET /instance falhou, porque a linha 820 usa `.json.isInstanceAdmin` sem verificar o estado.
- Cenário de falha: num ensaio ou CI numa base não vazia, a secção de papéis e de limite nunca corre e o job fica verde.
- Estado: confirmado.
- Recomendação: contar secções saltadas como falha, ou exigir base vazia com erro explícito; distinguir "API não respondeu" de "não é administrador".

### L12-11 — null-patch: a cobertura declarada ("every PATCH route") não corresponde à lista
- Ficheiro: scripts/smoke-test-null-patch.mjs:1, 44-113
- Área: testes
- Severidade: médio
- Descrição: o cabeçalho diz "every PATCH route". A lista tem 14 entradas escritas à mão (linhas 44-113). Há 21 declarações `@Patch(` nos controllers de apps/api/src. As 7 que faltam não são testadas e nada o assinala. Ao contrário de isolation.mjs, este script não lê os controllers.
- Estado: confirmado (contagem por grep).
- Recomendação: derivar a lista dos controllers como faz isolation.mjs, ou corrigir o cabeçalho.

### L12-12 — transfer-pairing: saldo vazio passa como 0,0000
- Ficheiro: scripts/smoke-test-transfer-pairing.sh:18, 69
- Área: testes
- Severidade: médio
- Descrição: `num()` faz `Number("")` = 0 e imprime "0.0000". A check "BB: 1000 − 1000" espera "0.0000". Se a conta BB não aparecer em /accounts ou a chamada falhar, `bal` devolve vazio e a check passa.
- Cenário de falha: conta BB ausente → "BB: 1000 − 1000" verde.
- Estado: confirmado.
- Recomendação: `num()` deve falhar com entrada vazia; ou comparar a string do saldo, não um número.

### L12-13 — categorization: "sem nova proposta" passa com qualquer resposta sem o campo proposal
- Ficheiro: scripts/smoke-test-categorization.sh:62
- Área: testes
- Severidade: médio
- Descrição: a check espera `""` e obtém `o.proposal`. Um 404, 401 ou 500 em JSON sem esse campo dá `''`, igual ao esperado. O teste de "já coberta" passa com o endpoint partido.
- Estado: confirmado.
- Recomendação: exigir HTTP 200 (com `code()`) antes de ler o campo e afirmar `null` ou ausência explícita.

### L12-14 — categorization: isolamento com ids que podem ficar vazios
- Ficheiro: scripts/smoke-test-categorization.sh:36, 49, 51, 69-72
- Área: testes
- Severidade: médio
- Descrição: `RULE` (linha 36), a confirmação do import (linha 49, `>/dev/null`) e `TX` (linha 51) não são verificados. Se a criação da regra falha, `RULE` fica vazio e as checks 69-70 atacam `/finance/categorization/rules/` (sem id); a resposta 404 faz passar "não altera regra alheia" e "não apaga regra alheia" sem testar isolamento. O mesmo para `TX` (71-72).
- Estado: confirmado.
- Recomendação: afirmar que cada id existe (`[[ -n "$RULE" ]] || fail`) e verificar o código das chamadas de preparação.

### L12-15 — people: "não muda o nome de quem tem acesso" espera 400, um código de validação
- Ficheiro: scripts/smoke-test-people.mjs:88-92
- Área: testes
- Severidade: médio
- Descrição: a check tem o rótulo de autorização mas espera 400. Uma recusa por permissões (403 ou 404, conforme o controller) faria o teste falhar; qualquer erro de validação com 400 faria passar.
- Cenário de falha: a API recusa corretamente com 403 e o teste fica vermelho; um 400 por outra razão deixa-o verde.
- Estado: plausível (não verifiquei o código que a API devolve para este caso).
- Recomendação: confirmar o código no controller de pessoas e afirmar esse código específico.

### L12-16 — benefit-cards: validação de benefitKind testada com lote inexistente
- Ficheiro: scripts/smoke-test-benefit-cards.mjs:155-163
- Área: testes
- Severidade: médio
- Descrição: "benefitKind inválido = 400" envia o pedido para `/finance/imports/00000000-…/confirm`, um lote que não existe. O 400 pode vir da procura do lote (ou de outra validação), não do enum. Não há lote real que prove a validação.
- Estado: plausível.
- Recomendação: criar um lote real (como nas linhas 137-149), enviar `benefitKind` inválido e afirmar o código e que nada foi importado.

### L12-17 — Nenhum script confirma o alvo antes de escrever ou apagar dados
- Ficheiro: scripts/smoke-test-isolation.mjs:22; scripts/smoke-test-null-patch.mjs:6; scripts/smoke-test-people.mjs:8; scripts/smoke-test-categorization.sh:9; scripts/smoke-test-transfer-pairing.sh:8 (padrão igual nos restantes)
- Área: scripts
- Severidade: médio
- Descrição: o alvo é `process.argv[2] ?? 'http://127.0.0.1:3333'` ou `${1:-http://127.0.0.1:3333}`. O valor por defeito é local, o que está certo, mas o argumento aceita qualquer URL. Os scripts criam utilizadores, mudam palavras-passe (isolation 939-944), revogam sessões, apagam transações (refunds 233; isolation 413) e alteram a instância (people 59, 99). Nenhum verifica que o host é local nem pede confirmação, contrariando a regra de confirmar o alvo antes de operações destrutivas.
- Cenário de falha: `node scripts/smoke-test-isolation.mjs https://<host-nao-local>` escreve e apaga dados nessa instância.
- Estado: confirmado.
- Recomendação: recusar hosts que não sejam 127.0.0.1, localhost ou ::1 salvo flag explícita, e imprimir o alvo antes de começar.

### L12-18 — Secções de isolamento sem pré-condições verificadas
- Ficheiro: scripts/smoke-test-calendar.mjs:35-39, 88-92; scripts/smoke-test-contracts.mjs:33-35, 55-56, 88-101
- Área: testes
- Severidade: médio
- Descrição: a secção de isolamento usa `first.json.id` (calendar 88-92) e `contract`, `debit` e `bill` (contracts 56, 88-100) sem verificar que existem. Se a criação falhou, a URL fica `/events/undefined` ou `/debits/undefined/audit`, o 404 está garantido e as checks de isolamento passam. A falha só aparece na secção anterior.
- Cenário de falha: a criação do evento falha → "acessos alheios = 404" passa sem testar o isolamento.
- Estado: confirmado.
- Recomendação: afirmar o id antes da secção (`if (!id) throw`), para que a secção nunca passe vacuamente.

### L12-19 — "mesmo id" passa quando as duas chamadas falham
- Ficheiro: scripts/smoke-test-benefit-cards.mjs:63; scripts/smoke-test-calendar.mjs:39
- Área: testes
- Severidade: baixo
- Descrição: `check` compara com `JSON.stringify` (scripts/lib/client.mjs:46). `JSON.stringify(undefined)` é `undefined`, e `undefined === undefined` é verdadeiro. Se as duas chamadas devolvem erro sem `id`, a check de idempotência passa. Nos dois casos há outra check que falha (criação em calendar:38; saldo em benefit-cards:64), por isso o exit code continua 1; a asserção de idempotência é que não prova nada.
- Estado: confirmado.
- Recomendação: afirmar que `first.json.id` é string não vazia antes de comparar.

### L12-20 — Registos não verificados nos scripts
- Ficheiro: scripts/smoke-test-import-brazil.sh:25-26; scripts/smoke-test-import.sh:43-44; scripts/smoke-test-categorization.sh:23-24; scripts/smoke-test-e2e-multicurrency.sh:28-30; scripts/smoke-test-transfer-pairing.sh:19-20; scripts/smoke-test-benefit-cards.mjs:13; scripts/smoke-test-calendar.mjs:10; scripts/smoke-test-contracts.mjs:12; scripts/smoke-test-refunds.mjs:12; scripts/smoke-test-null-patch.mjs:9; scripts/smoke-test-people.mjs:13
- Área: scripts
- Severidade: baixo
- Descrição: a resposta de /auth/register não é verificada (`>/dev/null`, ou `await` sem olhar ao estado). Se falhar, as chamadas seguintes dão 401 e as checks falham, por isso não há falso verde; mas a causa fica escondida atrás de dezenas de falhas aparentemente não relacionadas.
- Estado: confirmado.
- Recomendação: falhar logo no registo e imprimir a mensagem da API.

### L12-21 — investments.sh: cabeçalho e secções copiados de outro script
- Ficheiro: scripts/smoke-test-investments.sh:7, 37-40
- Área: outra
- Severidade: baixo
- Descrição: a linha 7 indica como uso `scripts/smoke-test-account-card-management.sh`, que é outro script. A linha 37 imprime "gestão de contas e cartões" e a 38 e 40 repetem `S="$(date +%s)"` com o echo "cadastro de investimentos" sem separação.
- Estado: confirmado.
- Recomendação: corrigir o cabeçalho e remover a linha duplicada.

### L12-22 — import.sh: ficheiro temporário fora do trap
- Ficheiro: scripts/smoke-test-import.sh:131-136 (trap na linha 12)
- Área: scripts
- Severidade: baixo
- Descrição: `JAR2=$(mktemp)` não está no trap; é removido à mão na linha 136. Se o script sair antes (set -e), o ficheiro fica no diretório temporário.
- Estado: confirmado.
- Recomendação: acrescentar JAR2 ao trap e usar `mktemp -t` com o mesmo padrão dos outros.

### L12-23 — e2e-multicurrency: SMOKE_EMAIL pode gravar um email real
- Ficheiro: scripts/smoke-test-e2e-multicurrency.sh:26-27
- Área: segurança
- Severidade: baixo
- Descrição: `SMOKE_EMAIL` substitui o email do utilizador de teste por qualquer valor, sem validar o domínio (os restantes usam `@exemplo.local`). Se for definido com um endereço real, esse endereço fica gravado na base de teste. O motivo ("inspecionar no browser") não justifica o risco; a regra do projeto é não usar dados pessoais reais em testes.
- Estado: plausível (depende do uso que se faz da variável).
- Recomendação: exigir o domínio `@exemplo.local` ou retirar a variável.

### L12-24 — e2e-multicurrency: rótulo da check não corresponde ao que testa
- Ficheiro: scripts/smoke-test-e2e-multicurrency.sh:113
- Área: testes
- Severidade: baixo
- Descrição: "transferências fora dos totais" compara `o.byCurrency.length` com 2 (número de moedas). Não testa que as transferências ficam fora dos totais.
- Estado: confirmado.
- Recomendação: renomear a check ou afirmar diretamente os totais que excluem as transferências.

### L12-25 — refunds: openCount devolve 0 quando a inbox falha
- Ficheiro: scripts/smoke-test-refunds.mjs:195-200 (linha 198)
- Área: testes
- Severidade: baixo
- Descrição: `body.items ?? []` transforma uma resposta de erro (sem items) numa lista vazia. A contagem passa a 0 e as checks comparam com `before`, que também pode ser 0. "ligar o reembolso fecha o alerta" (linha 229) passa com 0 = 0 se a inbox estiver partida.
- Estado: confirmado.
- Recomendação: afirmar `status === 200` dentro de `alerts()`.

### L12-26 — Palavra-passe de teste constante e versionada
- Ficheiro: scripts/lib/client.mjs:65 (também os .sh: smoke-test-import.sh:44, smoke-test-categorization.sh:23, smoke-test-e2e-multicurrency.sh:29, smoke-test-transfer-pairing.sh:19, smoke-test-import-brazil.sh:26; e smoke-test-isolation.mjs:943 e 980-985 com `dummy-…`)
- Área: segurança
- Severidade: baixo
- Descrição: `palavra-passe-de-teste-123` é literal no repositório. Não é credencial real (contas efémeras numa base de teste), mas a regra do projeto é "sem credenciais versionadas".
- Estado: confirmado (leitura); o impacto é baixo porque é só para contas de teste.
- Recomendação: gerar uma palavra-passe por execução e não a escrever como literal.

### L12-27 — people: includes(undefined) no teste "a lista não devolve o token"
- Ficheiro: scripts/smoke-test-people.mjs:62
- Área: testes
- Severidade: baixo
- Descrição: se `invite.json.token` for undefined (a linha 61 já falhou), `text.includes(undefined)` procura a string "undefined" e a check passa. Não prova que o token não aparece na lista.
- Estado: confirmado.
- Recomendação: afirmar que o token existe antes de o procurar.

### L12-28 — people: registo fechado só se reabre no fim do script
- Ficheiro: scripts/smoke-test-people.mjs:59, 99
- Área: scripts
- Severidade: baixo
- Descrição: a linha 59 fecha o registo e a 99 reabre-o, sem try/finally. Uma exceção entre as duas (p.ex. a linha 73, `(await member.get('/profile')).json.person.id`, se a resposta não tiver `person`) deixa o registo fechado na base de teste.
- Estado: plausível.
- Recomendação: reabrir num finally ou repor o estado no arranque.

### L12-29 — isolation: 80 logins deixam o endereço bloqueado durante 10 minutos
- Ficheiro: scripts/smoke-test-isolation.mjs:995-1003
- Área: scripts
- Severidade: baixo
- Descrição: o efeito é documentado no comentário da linha 995 ("blocks this machine's address for ten minutes"), mas os outros scripts do lote correm no mesmo endereço. Um script que corra a seguir, nessa janela, recebe 429 e falha sem causa visível.
- Estado: confirmado.
- Recomendação: correr em job separado e por último, ou imprimir um aviso no início.

### L12-30 — Dependência de dados de seed e critério de folha inconsistente
- Ficheiro: scripts/smoke-test-import-brazil.sh:30; scripts/smoke-test-e2e-multicurrency.sh:39
- Área: scripts
- Severidade: baixo
- Descrição: import-brazil escolhe a categoria pelo nome 'Supermercado' (dado de seed). Se o nome mudar, CAT fica vazio e o confirm envia categoryId vazio, com falha pouco clara. multicurrency escolhe a despesa por `c.path`, campo que os outros scripts não usam (usam `parentId`), e cai para a primeira despesa, possivelmente uma categoria-pai.
- Estado: plausível.
- Recomendação: um helper único que escolha a categoria-folha por `parentId` e falhe de forma explícita se não existir.

### L12-31 — import.sh: saldo lido pela posição o[0]
- Ficheiro: scripts/smoke-test-import.sh:85, 99, 113
- Área: testes
- Severidade: baixo
- Descrição: o saldo é lido de `o[0]` (primeira conta da lista) e não da conta criada (ACC_ID). Correto hoje porque é a única conta do household, mas deixa de medir o que o nome diz se a ordem mudar ou se houver mais contas.
- Estado: confirmado.
- Recomendação: `find(a => a.id === ACC_ID)`.

### L12-32 — contracts: "o débito não foi alterado" lê o primeiro movimento, não o débito
- Ficheiro: scripts/smoke-test-contracts.mjs:64
- Área: testes
- Severidade: baixo
- Descrição: `items[0].amount` assume que o primeiro item da lista é o débito criado nas linhas 45-55. A check não compara pelo id do débito (`debit`), que é o que se quer testar.
- Estado: plausível (depende da ordenação da API, que não verifiquei).
- Recomendação: `find(t => t.id === debit).amount`.

### L12-33 — Asserções que aceitam qualquer 400
- Ficheiro: scripts/smoke-test-benefit-cards.mjs:27-35, 95; scripts/smoke-test-contracts.mjs:24-32; scripts/smoke-test-refunds.mjs:77-89; scripts/smoke-test-categorization.sh:38-39
- Área: testes
- Severidade: baixo
- Descrição: estas checks comparam só o código 400, sem verificar a mensagem nem que o mesmo pedido com o campo corrigido passa (controlo positivo). Um 400 por outra razão (campo obrigatório em falta, formato de id) faz PASS. isolation.mjs usa controlo positivo (linhas 446-449 e 745-746); estes não.
- Estado: confirmado.
- Recomendação: para cada caso, enviar um controlo válido no mesmo formato, ou afirmar o código e o campo de erro.

### L12-34 — Helpers duplicados em seis scripts bash
- Ficheiro: scripts/smoke-test-import.sh:17-35; scripts/smoke-test-import-brazil.sh:15-23; scripts/smoke-test-categorization.sh:14-23; scripts/smoke-test-e2e-multicurrency.sh:16-24; scripts/smoke-test-transfer-pairing.sh:13-19; scripts/smoke-test-investments.sh:17-31
- Área: outra
- Severidade: baixo
- Descrição: `check`, `api`/`call`, `jqv` e `register` estão copiados em cada script com diferenças (p.ex. `check` usa `local` em import.sh e não nos outros; investments.sh lê o código HTTP por outro caminho, `CODE`). Cada correção (L12-04, L12-12) tem de ser replicada seis vezes e já divergiu.
- Estado: confirmado.
- Recomendação: um único scripts/lib/smoke.sh com check/api/jqv, ou migrar estes testes para o cliente .mjs que já existe.

### L12-35 — import.sh: confirm de importação por outro household não é testado
- Ficheiro: scripts/smoke-test-import.sh:134-135
- Área: testes
- Severidade: baixo
- Descrição: só se testa `GET .../preview` por outro household. A escrita (`POST .../confirm`) não é verificada neste script. Está coberta em isolation.mjs (linhas 703-711), com a fraqueza de L12-06.
- Estado: confirmado (ausência no script).
- Recomendação: acrescentar o confirm com 404 esperado.

---

Resumo por severidade: alto 5 (L12-01 a L12-05); médio 13 (L12-06 a L12-18); baixo 17 (L12-19 a L12-35). Total 35.


### Lote 13 — achados do subagente


Base: worktree read-only de origin/main 8c52a256. Caminhos relativos a `scripts/` e `deploy/` do worktree. Nenhum teste foi executado.

### L13-01 — Retenção destrutiva num diretório de backups sem confirmação do alvo
- Ficheiro: scripts/test-backup-restore.mjs:19, 21, 318, 330 (ver também deploy/compose.prod.yaml:113)
- Área: backup
- Severidade: alto
- Descrição concreta: a única guarda do script é `COMPOSE_PROJECT_NAME` começar por `home-erp-test`. `BACKUP_HOST_DIR` é lido (linha 19) e usado como destino montado no contentor de backup, sem qualquer validação. A secção 6 aplica `retention: { keepLast: 2 }` (linha 318), o que faz a API apagar todos os conjuntos `scheduled-or-manual` exceto os 2 mais recentes e o último ensaiado. O próprio script assume que o diretório só contém os seus backups (linha 330 conta `home-erp-\d` no disco e espera exatamente 3). Em compose.prod.yaml o valor por omissão é `/srv/backups/home-erp`, ou seja, o destino real.
- Cenário de falha concreto: o operador exporta `BACKUP_HOST_DIR` com o caminho dos backups reais (ou herda essa variável do shell) e corre o teste com um projeto de teste. A secção 6 apaga os backups reais agendados, exceto os dois mais recentes, sem qualquer pergunta de confirmação. O AGENTS.md exige confirmar o alvo antes de operações destrutivas.
- Estado: confirmado
- Recomendação: exigir que `BACKUP_HOST_DIR` esteja sob um prefixo de teste explícito (por exemplo, obrigar a um nome com `home-erp-test` no caminho) ou exigir uma variável de confirmação com o nome do diretório. Verificar também que o diretório está vazio ou contém apenas conjuntos de teste (datas 2099 ou nomes criados pelo próprio teste) antes da secção 6.

### L13-02 — Verificação de isolamento do contentor web passa quando o `docker exec` falha
- Ficheiro: scripts/test-backup-restore.mjs:143-148
- Área: testes (segurança)
- Severidade: alto
- Descrição concreta: `spawnSync(...).stdout` é lido sem verificar `status`. Se `docker exec` falhar (contentor `web` parado, nome errado, `curl` ausente na imagem), o stdout é `''` e a condição `fromWeb === '000' || fromWeb === ''` é verdadeira. A asserção «o contentor web (exposto) não alcança o agente» passa sem ter executado nenhum pedido.
- Cenário de falha concreto: o contentor web não tem `curl`, ou está parado por outro motivo. O teste reporta «ok» para a fronteira de rede entre o contentor exposto e o agente de backup, que é uma propriedade de segurança.
- Estado: confirmado
- Recomendação: tratar `status !== 0` como falha e exigir o código HTTP real (`000` é o único valor aceite e só quando `status === 0` e a saída é `000`). Acrescentar um controlo positivo: a mesma sonda a partir do contentor `api` tem de responder.

### L13-03 — Teste de isolamento assume o mesmo resultado com a palavra-passe errada
- Ficheiro: scripts/test-backup-restore.mjs:878
- Área: testes
- Severidade: médio
- Descrição concreta: `reader.login(PASSWORD)` usa a palavra-passe antiga, que o próprio teste mudou para `NEW_PASSWORD` (linha 837). A resposta é sempre 401, quer o leitor esteja bloqueado quer não. A asserção «sem repor os outros» não distingue «continua bloqueado» de «foi desbloqueado mas a palavra-passe está errada».
- Cenário de falha concreto: o comando `restore-access` repõe todos os utilizadores por engano. A linha 878 continua a passar, porque a palavra-passe antiga é recusada de qualquer forma. Só a linha 873 (com a palavra-passe correta) detetaria o problema, e a 878 não acrescenta cobertura.
- Estado: confirmado
- Recomendação: usar `NEW_PASSWORD` nesta asserção, para que o único motivo de 401 seja o bloqueio.

### L13-04 — Verificação de fuga de credenciais fica vazia se a variável não existir
- Ficheiro: scripts/test-backup-restore.mjs:33, 256-258, 595-597
- Área: segurança
- Severidade: médio
- Descrição concreta: `envVars` é construído com `/^[A-Z_]+=/`, por isso nomes com dígitos são ignorados, e os valores não retiram aspas. Nas asserções «o registo não contém credenciais» (linha 258) e «sem expor credenciais na saída» (linha 597), `[envVars.X, ...].some((s) => log.includes(s))` com `s === undefined` converte para `"undefined"` e não encontra nada. Com a variável em falta, ou com valor entre aspas, a verificação passa sem comparar nenhum segredo.
- Cenário de falha concreto: o ficheiro de ambiente usado tem `POSTGRES_PASSWORD="..."` (com aspas) ou não tem `BACKUP_AGENT_TOKEN`. O registo de backup expõe a palavra-passe e o teste reporta «não contém credenciais».
- Estado: confirmado (o caso `undefined` está confirmado pela leitura de 33 e 258; o caso das aspas é uma inferência do parser)
- Recomendação: falhar se alguma das variáveis obrigatórias estiver em falta ou vazia, retirar aspas ao ler o ficheiro, e não usar `includes` com `undefined`.

### L13-05 — Recusas de `recover.sh` só verificam o código de saída 1
- Ficheiro: scripts/test-backup-restore.mjs:576-585 e 797-802
- Área: testes
- Severidade: médio
- Descrição concreta: as asserções «recusa sem a confirmação escrita», «recusa um destino fora do formato», «recusa um nome de backup inválido» e «recusa opções desconhecidas» verificam apenas `status === 1`. Qualquer erro de utilização do script (ficheiro em falta, dependência ausente, erro de sintaxe no próprio script) devolve também 1 e passa.
- Cenário de falha concreto: uma alteração a `recover.sh` faz com que a confirmação passe a ser aceite, mas o script falha depois por outro motivo com código 1. O teste continua a dar «ok» para «recusa sem a confirmação escrita».
- Estado: confirmado (o código 1 é o usado nestas asserções; a sua exclusividade em `recover.sh` não foi verificada, por isso a severidade fica em médio)
- Recomendação: verificar também a mensagem de recusa na saída (por exemplo, a confirmação em falta) e que o backup, a base e os ficheiros ficaram intactos depois de cada recusa.

### L13-06 — Cenário «versão mais recente» altera INFO.txt sem recalcular o manifesto
- Ficheiro: scripts/test-backup-restore.mjs:746-754 (comparar com 653 e 686-689)
- Área: backup
- Severidade: médio
- Descrição concreta: no caso c) o `clone` altera só `INFO.txt` (linha 746) e não chama `writeSums`, ao contrário do que fazem os casos a) e b). O `SHA256SUMS` copiado de `fresh` inclui o hash original de `INFO.txt` (asserção da linha 653). `deploy/scripts/verify-backup.sh:26` recusa com «INFO.txt não confere com SHA256SUMS». A asserção da linha 749 espera `/versão mais recente/`, que é a mensagem do caminho de versão do agente.
- Cenário de falha concreto: se a verificação de integridade correr antes da regra de versão, a asserção 749 falha de forma permanente, e a regra «versão mais recente com o mesmo esquema» nunca é exercitada. Se a verificação correr depois, o teste está correto mas o caso fica dependente da ordem interna do agente, que não foi verificada.
- Estado: plausível (a ordem de verificação dentro do agente não foi lida; a falta de `writeSums` é confirmada)
- Recomendação: recalcular o `SHA256SUMS` depois de alterar o `INFO.txt` neste caso (como em b), para isolar a regra de versão, e confirmar a mensagem real do agente para essa recusa.

### L13-07 — Renomeação de tabela de teste sem reposição garantida
- Ficheiro: scripts/test-backup-restore.mjs:865, 868-870
- Área: testes
- Severidade: baixo
- Descrição concreta: `alter table core.household_memberships rename to hm_hidden_by_test` não está num `try/finally`, ao contrário das secções 6, 7 e 15 com variações. Se `restore-live.sh` falhar antes de repor a base (o teste só verifica `status === 0` na linha 868 e continua), a tabela fica renomeada para as secções seguintes. O restauro substitui a base pelo backup tirado na linha 864, que é anterior à renomeação, por isso no caminho feliz não há resíduo.
- Cenário de falha concreto: o `restore-live.sh` sai com erro depois de substituir a base mas antes de a repor. As secções seguintes falham com erros de tabela inexistente, e a causa fica escondida.
- Estado: confirmado (a ausência de finally é confirmada; o efeito depende do caminho de falha)
- Recomendação: envolver a renomeação em `try/finally` com reposição explícita, ou usar um teste de restauro isolado para este caso.

### L13-08 — `ROUNDS` inválido torna a asserção de «imports em cada ronda» vacuamente verdadeira
- Ficheiro: scripts/test-backup-consistency.mjs:311-327
- Área: testes
- Severidade: médio
- Descrição concreta: `Number(process.env.ROUNDS ?? 8)` pode dar `0` ou `NaN`. Com 0 rondas, o ciclo não corre, `rows` fica com um único elemento e `rows.every((n, i) => i === 0 || ...)` devolve `true`. A asserção «imports really happened during every round» passa sem nenhuma ronda ter sido executada. Não há asserção do número de rondas.
- Cenário de falha concreto: `ROUNDS=0` ou `ROUNDS=abc` (ou uma variável de ambiente herdada) faz com que o teste de backup concorrente não execute nenhum backup, e mesmo assim termina com todas as asserções verdes.
- Estado: confirmado
- Recomendação: validar `ROUNDS` como inteiro maior ou igual a 1, e exigir `rows.length === rounds + 1` antes de avaliar a asserção.

### L13-09 — Teste de limpeza de `bkp013` dá «✓» quando o `psql` falha
- Ficheiro: scripts/test-bkp013-leftovers.sh:81
- Área: testes (backup)
- Severidade: médio
- Descrição concreta: `databases | grep -qx "$ORPHAN_DB" && fail ... || echo "✓ base órfã apagada"`. Com `pipefail` ativo, se `databases` falhar (por exemplo, o contentor PostgreSQL morreu, ou o `psql` devolve erro), o `grep` não encontra nada e a condição da esquerda é falsa, e a linha imprime «✓ base órfã apagada». As linhas 84 e 86 não têm este problema porque usam `|| fail`.
- Cenário de falha concreto: a base órfã não foi apagada, mas a consulta falha por outro motivo. O script imprime o ✓ e segue; a verificação de que a base foi apagada nunca aconteceu.
- Estado: confirmado
- Recomendação: usar a mesma forma das linhas 84 e 86 (`if ! databases | grep -qx ...` com `fail` explícito), ou capturar primeiro a lista de bases e só depois procurar a órfã.

### L13-10 — Teste de bloqueio de `bkp015` não tem asserção e um ramo sem falha
- Ficheiro: scripts/test-bkp015-locking.sh:23-27 (salto silencioso) e 81-88 (teste 3)
- Área: testes (backup)
- Severidade: médio
- Descrição concreta: (a) quando `flock` não existe, o script imprime um aviso e sai com `exit 0`. `deploy/scripts/lib.sh:85` depende de `flock` para o bloqueio, e o teste fica sem correr sem que nenhuma falha seja reportada. Em macOS, sem `flock` instalado, o resultado é «passou». (b) O teste 3 nunca falha: a condição `[[ "$PERMS" =~ 6 ]]` aceita qualquer permissão que contenha um 6, e o ramo `else` só imprime «⚠ … mas o teste passa», sem definir `fail`.
- Cenário de falha concreto: o ficheiro de bloqueio é criado com permissões 644 (legível por todos). O teste 3 imprime «⚠» e o script termina com código 0, como se nada se tivesse passado.
- Estado: confirmado
- Recomendação: (a) sair com erro (ou com um código distinto de sucesso) quando `flock` falta, e executar a parte que não depende dele. (b) Fazer o teste 3 falhar quando as permissões não forem `600`, e não aceitar um padrão que apanha qualquer número com 6.

### L13-11 — Teste de `bkp021` testa uma cópia da função, não a de produção
- Ficheiro: scripts/test-bkp021-collision.sh:15-44 (cópia de `get_unique_stamp`); comentário 24-25; comentário 81 e asserção 82
- Área: testes (backup)
- Severidade: alto
- Descrição concreta: o comentário das linhas 24-25 diz que a função é extraída de `restore-live.sh`, mas o ficheiro define `get_unique_stamp()` à mão (linhas 26-44) e nunca lê nem faz `source` de `restore-live.sh`. As três asserções passam sobre a cópia, por isso alterações ao `restore-live.sh` (regressões no BKP-021) não são detetadas. O mock `db_state` (linhas 15-22) só reconhece nomes com `colliding`, e nenhum teste usa esse nome, por isso esse ramo é código morto. O comentário da linha 81 diz «monotonically increasing», mas a asserção 82 só verifica que os três valores são diferentes.
- Cenário de falha concreto: alguém corrige o `get_unique_stamp` de produção e introduz um erro na verificação de `.pre-restore-*`. Este teste continua verde, porque não usa o código alterado.
- Estado: confirmado
- Recomendação: extrair a função real com `sed` (como faz `bkp021-regression`) ou fazer `source` de uma biblioteca, e eliminar o mock não usado. Corrigir o comentário ou a asserção para dizer o que se verifica de facto.

### L13-12 — Verificação de ordenação de `bkp021` lê o texto do script, não o comportamento
- Ficheiro: scripts/test-bkp021-order.sh:58-61
- Área: testes (backup)
- Severidade: baixo
- Descrição concreta: o teste 4 confirma que `restore-live.sh` usa `copy_order` com `grep -q 'order by \$(copy_order)'`. A asserção passa se o texto existir, mesmo em comentário ou em código que não é executado.
- Cenário de falha concreto: `restore-live.sh` deixa de usar `copy_order` no rollback mas o texto continua num comentário; o teste passa.
- Estado: plausível
- Recomendação: verificar o efeito (por exemplo, executar a consulta de rollback com o mesmo `copy_order` e comparar), ou aceitar que é uma verificação textual e dizê-lo no comentário.

### L13-13 — Teste de bloqueio entre processos depende de um atraso fixo
- Ficheiro: scripts/test-bkp015-locking.sh:58, 66-70; scripts/test-backup-restore.mjs:308-310
- Área: testes
- Severidade: baixo
- Descrição concreta: o teste 2 de `bkp015` espera `sleep 0.5` antes de tentar o segundo bloqueio, presumindo que o primeiro processo já o adquiriu. Em máquinas lentas, o segundo processo ganha o bloqueio e o resultado é 0, o que faz falhar o teste de forma não determinística. O mesmo padrão aparece em `test-backup-restore.mjs` (linha 308, `sleep(1500)`) para o processo que segura o bloqueio.
- Cenário de falha concreto: máquina sobrecarregada; o teste falha de forma intermitente, sem ligação ao código.
- Estado: plausível
- Recomendação: esperar por um sinal (por exemplo, um ficheiro escrito pelo processo que segura o bloqueio) em vez de tempo fixo.

### L13-14 — Smoke test passa a verificação de categorias quando a categoria não existe
- Ficheiro: scripts/smoke-test.sh:63
- Área: smoke
- Severidade: médio
- Descrição concreta: `[[ -n "$CAT_SUPER" ]] && check "categorias por omissão criadas" "ok" "ok"`. Se a categoria não for encontrada, a condição é falsa, `check` não é chamado, nada é registado como falha e o script segue. A própria asserção é tautológica: compara a constante `"ok"` com a constante `"ok"`, por isso nunca falha.
- Cenário de falha concreto: a API renomeia «Supermercado» ou não devolve categorias. As categorias ficam vazias e a verificação não aparece no resultado. As criações seguintes com `categoryId` vazio falham, e algumas verificações de saldo acabam por falhar. Mas o relatório não mostra a causa, e o número de verificações passadas fica errado.
- Estado: confirmado
- Recomendação: substituir por `check "categorias por omissão criadas" "ok" "$([[ -n "$CAT_SUPER" && -n "$CAT_SALARIO" && -n "$CAT_ELETRO" && -n "$CAT_TAXAS" ]] && echo ok || echo em-falta)"` ou equivalente, para que a ausência seja sempre uma falha.

### L13-15 — Smoke test aceita qualquer URL de destino e escreve dados nela
- Ficheiro: scripts/smoke-test.sh:13 (e o uso em 52-54, 167-168)
- Área: smoke (segurança)
- Severidade: médio
- Descrição concreta: o valor por omissão é local (`http://127.0.0.1:3333`), mas o primeiro argumento aceita qualquer URL. O script regista um household, contas, cartões e transações e um segundo utilizador («intruso») nessa instância, sem perguntar nem verificar o destino. O AGENTS.md proíbe apontar para produção por omissão; aqui o que está em causa é o destino passado explicitamente.
- Cenário de falha concreto: o operador escreve `scripts/smoke-test.sh https://erp.exemplo` (ou um endereço da rede doméstica que não é o ambiente de desenvolvimento). Os dados de teste e o utilizador «intruso» ficam criados na instância real, e não há nada a limpar.
- Estado: plausível (depende de como o script é usado; o código aceita qualquer destino)
- Recomendação: recusar hosts que não sejam `127.0.0.1`, `localhost`, `[::1]` ou `*.localhost`, a não ser com uma opção explícita de confirmação.

### L13-16 — Respostas de escrita do smoke test são descartadas
- Ficheiro: scripts/smoke-test.sh:85-86, 94, 112-114, 129, 133, 153
- Área: smoke
- Severidade: baixo
- Descrição concreta: as chamadas de escrita são feitas com `>/dev/null`, sem verificar o código HTTP. Um erro de criação só aparece indiretamente, num saldo ou num total posterior, e nalguns casos a verificação posterior é ela própria uma asserção negativa (ver L13-17).
- Cenário de falha concreto: a criação de uma despesa falha com 500. A verificação de saldo seguinte falha, o que é bom, mas a causa não aparece no relatório.
- Estado: confirmado
- Recomendação: registar o código HTTP de cada escrita e acrescentar uma verificação de estado por escrita.

### L13-17 — Asserção negativa do pagamento de fatura passa quando o pagamento falha
- Ficheiro: scripts/smoke-test.sh:153, 155-157
- Área: smoke
- Severidade: baixo
- Descrição concreta: `check "pagamento da fatura NÃO cria segunda despesa" "$EXP_BEFORE" "$EXP_AFTER"` passa se o pagamento não chegar a ser criado, porque nesse caso também não há segunda despesa. O resultado de `api POST /transactions/card-payment` é descartado (`>/dev/null`). A falha só é detetada pela verificação da linha 160 (fatura marcada como paga).
- Cenário de falha concreto: o pagamento falha. A asserção de «sem dupla contagem» passa, e só a linha 160 falha.
- Estado: confirmado
- Recomendação: verificar o código HTTP do pagamento antes da asserção de dupla contagem, para que a asserção só conte quando o pagamento existiu.

### L13-18 — Atribuição duplicada e não usada de `STMT_AUG`
- Ficheiro: scripts/smoke-test.sh:148 e 150
- Área: smoke
- Severidade: baixo
- Descrição concreta: `STMT_AUG` é atribuída na linha 148 com base em `$STMTS`, e depois reatribuída na linha 150 com base em `$STMTS2`. O valor da linha 148 nunca é usado.
- Cenário de falha concreto: não há falha; é código morto que pode confundir quem altera o script.
- Estado: confirmado
- Recomendação: remover a linha 148 e a chamada que a alimenta.

### L13-19 — Asserções de «recusa» de `verify-backup.sh` passam com qualquer falha do script
- Ficheiro: scripts/test-backup-manifest.sh:48-49, 58, 65, 70
- Área: testes (backup)
- Severidade: médio
- Descrição concreta: `verify_refused` é `! HOME_ERP_MODE=docker bash verify-backup.sh ...`, por isso qualquer código de saída diferente de zero conta como recusa: a recusa legítima, um erro de ambiente (Docker indisponível, caminho errado) ou um erro de sintaxe. Os casos 2, 3 e 4 verificam que a adulteração ou a falta de INFO.txt é recusada, mas não que a recusa é por essa causa. O caso 1 (`verify_ok`) protege apenas que o script funciona no caso feliz.
- Cenário de falha concreto: o caso 3 (manifesto reduzido com INFO.txt adulterado) é recusado porque `verify-backup.sh` falha com um erro de ambiente. O teste reporta «recusado» e a correção RV-04 não é testada.
- Estado: confirmado
- Recomendação: exigir a mensagem de recusa específica do script (por exemplo, «SHA256SUMS não cobre INFO.txt») e não só o código de saída.

### L13-20 — Asserções de login dependem do texto exato dos logs e de JSON compacto
- Ficheiro: scripts/test-boot-guard.mjs:112, 124, 192
- Área: testes
- Severidade: baixo
- Descrição concreta: (a) `registrationOpen()` (linha 112) e a asserção da linha 192 procuram `"registrationOpen":true` sem espaços; um JSON com espaços faz a verificação «registo fechado» passar sempre. (b) A linha 124 é uma asserção negativa («não correu migração») baseada numa expressão regular sobre o texto dos logs; se a mensagem mudar, a negativa passa sem qualquer prova.
- Cenário de falha concreto: a API passa a serializar o JSON com espaços (ou muda a frase de log). O teste continua verde mesmo que o registo esteja aberto ou que as migrações tenham corrido.
- Estado: plausível
- Recomendação: fazer `JSON.parse` da resposta em vez de comparar texto, e tornar a asserção negativa dependente de uma condição positiva (por exemplo, o contador de migrações antes e depois).

### L13-21 — Verificação de nginx: a rota `/api/` aceita qualquer 200 do stub
- Ficheiro: scripts/test-deploy-nginx.sh:99 (stub em 30)
- Área: testes (segurança)
- Severidade: baixo
- Descrição concreta: a asserção «/api/ encaminha para a API (stub) com 200» usa só o código de estado. O stub responde 200 a qualquer caminho e com o mesmo corpo, por isso um `return 200` ou outra origem com 200 no próprio nginx passaria. Ao contrário da asserção da linha 80, esta não verifica o corpo `api-stub`.
- Cenário de falha concreto: uma alteração em `deploy/nginx.conf` responde com 200 em `/api/` a partir de outra origem. O teste continua verde.
- Estado: confirmado
- Recomendação: acrescentar a verificação do corpo `api-stub` à asserção da linha 99, como já se faz na linha 80 de `test-deploy-network.sh`.

### L13-22 — Topologia de rede da secção 2 é uma cópia manual, não a do compose
- Ficheiro: scripts/test-deploy-network.sh:48-51
- Área: testes
- Severidade: baixo
- Descrição concreta: a secção 1 valida a configuração real do compose (`compose config`), mas a secção 2 cria à mão as redes `--internal` e não verifica que são iguais às do compose. Uma alteração ao compose que a secção 1 não cubra (por exemplo, uma nova rede ou um alias) não é refletida na secção 2, que continua a provar uma topologia que já não é a de produção.
- Cenário de falha concreto: o serviço `postgres` passa a ter alias de rede adicionais no compose. A secção 1 continua verde (verifica só as redes de cada serviço) e a secção 2 não o vê.
- Estado: plausível
- Recomendação: derivar as redes da secção 2 a partir do JSON de `compose config`, ou comparar explicitamente os aliases.

### L13-23 — Teste de restauro usa uma variável de teste no script de produção
- Ficheiro: scripts/test-backup-restore.mjs:483-484 (hook); deploy/scripts/restore-live.sh:336
- Área: restauro (segurança)
- Severidade: baixo
- Descrição concreta: `restore-live.sh` falha de propósito depois da troca se `RESTORE_TEST_FAIL_AFTER_SWAP` estiver definida (linha 336). O teste de rollback depende desse caminho. Qualquer ambiente real que herde esta variável fica com um restauro que falha sempre depois da troca.
- Cenário de falha concreto: a variável fica definida no ambiente do anfitrião (por exemplo, de uma sessão de teste anterior). Um restauro real falha depois de substituir a base e aciona o rollback.
- Estado: confirmado
- Recomendação: exigir também uma variável de «modo de teste» explícita, ou remover o hook e testar o rollback com uma falha real induzida no ambiente de teste.

## Ficheiros lidos por inteiro

Todos os 14 ficheiros da lista foram lidos por inteiro com a ferramenta Read. Nenhum ficou por ler.


### Lote 14 — achados do subagente


Leitura integral dos 7 ficheiros da lista. Todas as linhas citadas foram verificadas no worktree.
Referência externa usada: `scripts/lib/client.mjs` (função `createChecker`, método `check`) e `deploy/scripts/restore-isolated.sh` (linhas 45-46, nome do contentor de ensaio).

### L14-01 — `check()` aprova sem avaliar quando é chamado só com label e função
- Ficheiro: scripts/test-restore-concurrency.mjs:133, 165, 182, 210
- Área: testes
- Severidade: crítico
- Descrição concreta: os quatro `check(...)` passam uma função como segundo argumento e não passam valor real. `createChecker().check` (scripts/lib/client.mjs) compara `JSON.stringify(expected) === JSON.stringify(actual)`. `JSON.stringify(fn)` é `undefined` e o terceiro argumento também é `undefined`, pelo que a comparação dá sempre verdadeiro. As funções nunca são invocadas.
- Cenário de falha concreto: remover por completo a proteção BKP-021 ou BKP-015 do `restore-live.sh` não faz o teste falhar. Os quatro checks passam, e o teste termina com "verificações passaram, 0 falhas".
- Estado: confirmado
- Recomendação: escrever cada check como `check(label, esperado, obtido)` com o resultado real da operação. Enquanto não houver verificação, remover a asserção ou marcar o teste como pendente e fora do conjunto que é reportado como passado.

### L14-02 — Verificações de BKP-021 são um placeholder e um grep de texto
- Ficheiro: scripts/test-restore-concurrency.mjs:161-162 (placeholder `return true`), 165-178 (grep ao script)
- Área: testes
- Severidade: alto
- Descrição concreta: a primeira verificação de BKP-021 cria as bases simuladas, calcula `env` (nunca usado) e devolve `true` com o comentário "Placeholder for now". A segunda verificação não executa `restore-live.sh`: procura as strings `already exists` ou `collision` no código-fonte. A alternativa `pre_restore.*exists` (linha 173) é uma string literal, nunca uma expressão regular, e nunca coincide.
- Cenário de falha concreto: um `restore-live.sh` que contenha a palavra "collision" em qualquer comentário passa a verificação, mesmo sem qualquer proteção de colisão de nomes.
- Estado: confirmado
- Recomendação: substituir por um teste comportamental: criar `homeerp_restore_<stamp>` e `homeerp_pre_restore_<stamp>` e confirmar que o restauro recusa antes de alterar algo. Remover a verificação por grep.

### L14-03 — O teste aborta no setup antes de criar o contentor do agente
- Ficheiro: scripts/test-restore-concurrency.mjs:83-94 (chamadas `must`), 97 (criação de `AGENT`)
- Área: testes
- Severidade: alto
- Descrição concreta: `must()` (linhas 37-41) executa `docker exec AGENT ...`. As chamadas `must` de `mkdir`, `psql`, `pg_dump` e `echo` estão nas linhas 83-94, mas o contentor `AGENT` só é criado na linha 97. Cada chamada falha com "agent command failed" e o `catch` (linhas 229-232) termina com `process.exit(1)`.
- Cenário de falha concreto: o teste nunca chega às verificações. Qualquer execução termina com erro de setup, sem resultado útil sobre BKP-021 nem BKP-015.
- Estado: confirmado
- Recomendação: mover a criação do contentor `AGENT` para antes do bloco de preparação do conjunto de backup, ou preparar o conjunto dentro do próprio contentor depois de criado (ver L14-04).

### L14-04 — Conjunto de backup escrito num caminho que não é o montado, e erro do tar mascarado
- Ficheiro: scripts/test-restore-concurrency.mjs:82-94 (escrita em `/tmp/test-backup-<pid>` dentro do contentor), 115 (montagem `${backupDir}:/backup:ro`), 94 (`tar ... -s '/^$//g' ... || true`)
- Área: testes
- Severidade: alto
- Descrição concreta: os ficheiros `db.dump`, `counts.txt` e `INFO.txt` são criados com `must()` dentro do contentor do agente, em `/tmp/test-backup-<pid>`. O contentor monta `${backupDir}` (caminho do host) em `/backup` (linha 115). O conjunto escrito e o conjunto montado não coincidem. Na linha 94, `-s` é uma opção do tar BSD, não do GNU tar que existe no contentor Linux; o erro é ignorado pelo `|| true`, pelo que `files.tar.gz` não é criado.
- Cenário de falha concreto: mesmo que o teste chegasse às verificações, `restore-live.sh` leria `/backup` (vazio, montado a partir de um diretório que o host nem chega a criar com conteúdo) e não encontraria `db.dump`. O erro seria atribuído ao produto, ou o teste passaria pelos checks vazios de L14-01.
- Estado: confirmado
- Recomendação: escrever os ficheiros diretamente em `/backup` (ou no caminho montado), criar `files.tar.gz` com `tar` compatível (sem `-s`) e remover o `|| true`.

### L14-05 — O teste de concorrência de bloqueio testa o `flock` do shell, não o produto
- Ficheiro: scripts/test-restore-concurrency.mjs:182-208 (exclusividade), 210-222 (libertação)
- Área: testes
- Severidade: alto
- Descrição concreta: "Lock should be exclusive across concurrent operations" executa um script próprio com `exec 9>` e `flock -n 9` e verifica apenas que o bloqueio foi obtido. Não chama `lock_operation` de `lib.sh` nem há segundo processo a competir. "Lock release should not interfere" só procura as strings `HOME_ERP_LOCK_HELD` e `flock` em `lib.sh`. O teste chama-se "concorrência", mas não executa nenhuma operação concorrente. O cabeçalho (linhas 8-9) descreve "recovery.sh e restore concorrentes", o que não acontece.
- Cenário de falha concreto: remover o bloqueio de `lib.sh` deixa ambos os checks a passar, porque o `flock` do shell de teste continua a funcionar.
- Estado: confirmado
- Recomendação: lançar duas operações reais (`restore-live.sh` e `recover.sh`) em paralelo e verificar que uma recusa com o bloqueio ocupado. Remover as verificações por grep.

### L14-06 — Limpeza só no caminho de sucesso; em erro ficam contentores e rede
- Ficheiro: scripts/test-restore-concurrency.mjs:227-228 (limpeza), 229-232 (`catch`)
- Área: scripts
- Severidade: médio
- Descrição concreta: `docker rm -fv AGENT PG` e `docker network rm NET` estão no bloco `try` após as verificações. O `catch` regista a falha e chama `process.exit(1)` sem limpeza. Não existe `finally`.
- Cenário de falha concreto: qualquer falha em L14-03 ou L14-04 deixa `home-erp-test-conc<pid>-pg`, `-agent` e a rede no Docker. Como os nomes incluem o pid, as execuções seguintes não colidem, mas os recursos acumulam-se.
- Estado: confirmado
- Recomendação: envolver em `try/finally` e remover o contentor, a rede e `/tmp/test-backup-<pid>` (no host) mesmo em erro.

### L14-07 — Código morto e comentários que falam de uma correção ainda por fazer
- Ficheiro: scripts/test-restore-concurrency.mjs:152-159 (`env` e `FILES_DIR` nunca usados), 161-162 ("implementation will be added"), 172 ("should be added in the fix"), 173 (alternativa literal)
- Área: scripts
- Severidade: baixo
- Descrição concreta: o objeto `env` (152-159) não é usado. Os comentários das linhas 161 e 172 descrevem trabalho futuro, o que os torna enganadores num teste que devia estar completo. A alternativa `pre_restore.*exists` na linha 173 nunca corresponde.
- Cenário de falha concreto: quem lê o teste conclui que a verificação de colisão existe, quando na verdade é um placeholder (L14-02).
- Estado: confirmado
- Recomendação: remover o código morto e os comentários de planeamento. Este achado fica resolvido ao reescrever o teste (L14-02).

### L14-08 — Espera por disponibilidade via socket Unix, sujeita à corrida com o servidor temporário de arranque
- Ficheiro: scripts/test-restore-concurrency.mjs:76; scripts/test-registration.mjs:69-70; scripts/test-restore-reconcile-admin.sh:37
- Área: testes
- Severidade: baixo
- Descrição concreta: `pg_isready -U postgres` (sem `-h`) e `psql 'select 1'` (sem `-h`) testam o socket Unix. A imagem oficial do PostgreSQL arranca um servidor temporário só com socket durante a inicialização, pelo que o teste pode considerar a base pronta antes do arranque definitivo. Em contraste, `scripts/test-restore-recovery.mjs:192` e `scripts/test-restore-cleanup.mjs:56` usam `-h 127.0.0.1` e evitam o problema.
- Cenário de falha concreto: `migrate deploy` ou o `schema` do reconcile correm durante a paragem do servidor temporário e falham de forma intermitente.
- Estado: plausível (o comportamento da imagem oficial não foi reproduzido, por restrição de só leitura)
- Recomendação: usar `-h 127.0.0.1` (TCP) na espera, como nos outros testes.

### L14-09 — Migrate fora do `try`: contentor PostgreSQL fica ativo se falhar; espera silenciosa
- Ficheiro: scripts/test-registration.mjs:68-76 (espera e `migrate deploy`), 78 (início do `try`), 215-222 (`finally`)
- Área: scripts
- Severidade: médio
- Descrição concreto: o ciclo de espera das linhas 68-75 termina sem erro após 40 tentativas (não há `throw`). O `prisma migrate deploy` da linha 76 está fora do `try` que começa na linha 78. Se falhar, o `finally` não corre e o contentor `he-test-registration-pg` (linha 12, lançado na linha 48) continua ativo.
- Cenário de falha concreto: uma base que não arranca faz o `execFileSync` de `migrate` lançar, o teste sai com erro, e o contentor de porta 5441 fica a ocupar a porta até ser removido à mão. A execução seguinte apaga-o pela linha 44, mas nesse meio tempo o porto está ocupado.
- Estado: confirmado
- Recomendação: lançar a espera e o `migrate` dentro do `try`, com `throw` explícito quando a base não fica pronta.

### L14-10 — Teste de persistência após reinício pode estar a falar com o processo antigo
- Ficheiro: scripts/test-registration.mjs:38-41 (`stopApi`), 174-175 (reinício), 26-37 (`startApi`), 27 (`stdio: 'ignore'`)
- Área: testes
- Severidade: médio
- Descrição concreta: `stopApi` envia SIGTERM e espera 800 ms fixos, sem aguardar o evento `exit`. `startApi` lança um novo processo no mesmo porto (3398) e espera pelo `/health/live`. Se o processo antigo ainda estiver vivo ao fim de 800 ms, o novo falha ao fazer `listen` (EADDRINUSE, invisível por `stdio: 'ignore'`) e o health check responde pelo processo antigo.
- Cenário de falha concreto: a secção 5 ("Persistência após reinício") passa sem que a API tenha reiniciado. Um cadastro que volte a abrir por omissão após reinício não seria detetado.
- Estado: plausível (depende do tempo de encerramento do Nest; o código não garante a espera)
- Recomendação: aguardar o evento `exit` do processo antes de lançar o novo, e confirmar o PID da API que responde (por exemplo, pelo header de versão ou pelo `pid` do processo). Ver a saída do processo em vez de a ignorar.

### L14-11 — Remoção de contentor por nome fixo, sem confirmar que é o do teste
- Ficheiro: scripts/test-registration.mjs:12 (nome fixo), 44 (`docker rm -f`)
- Área: scripts
- Severidade: baixo
- Descrição concreta: o contentor `he-test-registration-pg` é removido à força no arranque, sem verificar se foi criado por este teste. O `test-restore-cleanup.mjs` (cabeçalho, linhas 11-15) segue a regra de remover apenas o que consegue provar ser seu.
- Cenário de falha concreto: duas execuções em paralelo, ou um contentor com o mesmo nome criado manualmente, são apagados sem aviso.
- Estado: confirmado
- Recomendação: usar nome com sufixo de pid, como nos outros testes, ou verificar a etiqueta do contentor antes de o remover.

### L14-12 — Verificação fraca: "um dos utilizadores criados" é só "string não vazia"
- Ficheiro: scripts/test-registration.mjs:118-119
- Área: testes
- Severidade: baixo
- Descrição concreta: `check('o administrador registado é um dos utilizadores criados', true, adminEmail.length > 0)` não compara o email com os oito criados. O resultado de `psql` pode ser qualquer valor não vazio.
- Cenário de falha concreto: se `adminUserId` apontar para um utilizador de outra execução que ainda esteja na base, o teste passa.
- Estado: confirmado
- Recomendação: comparar `adminEmail` com a lista de emails de `uniqueEmail('par…')` usados na linha 108.

### L14-13 — O cenário D não testa a colisão que descreve: o nome do contentor "estranho" nunca coincide com o do script
- Ficheiro: scripts/test-restore-cleanup.mjs:226-231 (cenário D, nome na linha 228)
- Área: testes
- Severidade: médio
- Descrição concreta: o cenário D cria um contentor com o nome `home-erp-restore-${pid}`. O script de referência gera `NAME="home-erp-restore-$TOKEN"` com `TOKEN="$$-<hex aleatório>"` (deploy/scripts/restore-isolated.sh:45-46), ou seja `home-erp-restore-<pid>-<hex>`. O nome do cenário D nunca coincide com o do script, pelo que o teste não exerce a colisão anunciada no comentário da linha 223. As verificações das linhas 234-235 ("o outro contentor sobrevive") passam por construção.
- Cenário de falha concreto: uma limpeza que remova `home-erp-restore-*` sem filtro de pid apagaria o contentor de outro processo, e este teste continuaria a passar.
- Estado: confirmado (nomes verificados no script de referência)
- Recomendação: criar o contentor de colisão com o padrão exato `home-erp-restore-<pid>-<sufixo>`, usando um sufixo fixo, e confirmar que o `docker create` do script falha ou que o script não o remove.

### L14-14 — Filtro de prefixo para contentores restantes pode apanhar outro teste cujo pid começa pelos mesmos dígitos
- Ficheiro: scripts/test-restore-cleanup.mjs:271
- Área: scripts
- Severidade: baixo
- Descrição concreta: `name.startsWith(RUN)` com `RUN = home-erp-test-rcl<pid>` (linha 25) também apanha `home-erp-test-rcl<pid><dígitos>`, de outra execução com um pid mais longo. Este filtro só reporta, não remove, por isso o efeito é apenas um falso alarme "CLEANUP INCOMPLETE".
- Estado: plausível
- Recomendação: comparar com `RUN` seguido de `-` ou de fim de nome.

### L14-15 — O oráculo de perdas não vê o restauro de anfitrião nem o ramo `sh` da secção K
- Ficheiro: scripts/test-restore-quiescence.mjs:142 e 153 (únicos pontos que chamam `recordLosses`), 481 (`restore-full.sh` em `sh` direto, sem registo), 487-489 (`hostRecovery`, sem registo), 744-745 (secção V, "nothing was lost")
- Área: testes
- Severidade: médio
- Descrição concreta: `losses` só é preenchido por `recordLosses`, chamado a partir de `restore()` e `restoreKeepingCuts()`. As execuções de `restore-full.sh` (secção K, linha 481, e secção L, linha 503 via `hostRecovery`) não passam por nenhum dos dois. A secção V declara "nenhuma execução removeu nada" com base apenas nas execuções registadas.
- Cenário de falha concreto: `restore-full.sh` apaga uma cópia de dados ou um conjunto de ficheiros que existia antes da execução. O teste de perdas da secção V continua a passar, porque esse caso nunca foi registado.
- Estado: confirmado
- Recomendação: fazer as execuções de `hostRecovery` e a da linha 481 passar por `recordLosses` (ou por um `inventory` antes e depois), e incluir a secção V no critério.

### L14-16 — Sem `finally`: uma exceção deixa escritas em curso ou a API parada
- Ficheiro: scripts/test-restore-quiescence.mjs:296-297 (`inspect` seguido de `load.stop()`), 317-325 (`recover.sh`), 264-266 e 279 (API morta sem retorno), 343 (`done()` sem `try`)
- Área: testes
- Severidade: médio
- Descrição concreta: se `inspect` lançar (por exemplo, `waitJob` ao fim de 180 s), `load.stop()` nunca corre e os `writers` continuam a escrever, o que mantém o processo Node vivo. Na secção 3, se `waitJob` falhar depois de `dc('kill','api')`, a API fica parada e nada a repõe. No ramo `recover.sh` (317-325), se `spawn` emitir `error` em vez de `close`, a promessa nunca resolve e o `load.stop()` também não corre.
- Cenário de falha concreto: um restauro que não termina deixa o teste pendurado com escritas ativas; a stack de teste fica sem API e sem o bloqueio de escrita levantado.
- Estado: confirmado (a estrutura do código sem `finally` está verificada; o comportamento de `spawn` em erro é plausível)
- Recomendação: envolver os cenários em `try/finally` que param `load`, repõem a API (`dc up`) e tratam o evento `error` do `spawn`.

### L14-17 — `inBackup` deixa `q8_scratch` se `pg_restore` falhar
- Ficheiro: scripts/test-restore-quiescence.mjs:61-63
- Área: scripts
- Severidade: baixo
- Descrição concreta: `if (r.status !== 0) throw` (linha 61) acontece antes do `drop database q8_scratch` (linha 63). Uma falha de `pg_restore` deixa a base de trabalho no PostgreSQL da stack de teste.
- Cenário de falha concreto: a base `q8_scratch` fica a ocupar espaço na stack descartável até à próxima chamada (que a apaga com `if exists`). Impacto baixo porque a stack é descartável.
- Estado: confirmado
- Recomendação: pôr o `drop` num `finally`.

### L14-18 — Duas leituras do mesmo trabalho na mesma verificação; a fase pode mudar entre elas
- Ficheiro: scripts/test-restore-quiescence.mjs:214
- Área: testes
- Severidade: baixo
- Descrição concreta: `check('o restauro está à espera', [...], [agentJob(id).status, agentJob(id).phase])` chama `agentJob` duas vezes. Entre as duas chamadas o estado pode avançar, e a verificação pode falhar sem causa real.
- Estado: plausível
- Recomendação: ler o trabalho uma vez e usar o mesmo objeto para `status` e `phase`.

### L14-19 — A exceção de perdas para `drop-target` deixa a fase J sem oráculo de perdas
- Ficheiro: scripts/test-restore-recovery.mjs:142 (exceção), 470-474 (secção J)
- Área: testes
- Severidade: baixo
- Descrição concreta: `if (!fault?.startsWith('drop-target|')) recordLosses(...)` ignora por completo qualquer perda nessas execuções. O comentário da linha 141 justifica a exceção (a base é apagada por "outro"), mas a exceção não distingue o que o restauro removeu do que foi removido de fora. Os checks da secção J só verificam `[3, true]` e a ausência de "estado anterior reposto".
- Cenário de falha concreto: um restauro que, depois de a base ter sido apagada por fora, remova ficheiros ou cópias sem registo nessa execução passa sem ser detetado.
- Estado: confirmado
- Recomendação: registar as perdas também nesses casos, com a base apagada excluída explicitamente pelo nome, em vez de ignorar a execução inteira.

### L14-20 — O ensaio de rollback salta a etapa de backup de segurança, pelo que não testa o procedimento real
- Ficheiro: scripts/test-upgrade.mjs:555-559 (`--allow-empty-target`, `--skip-safety-backup`), 556-557 (comentário)
- Área: upgrade
- Severidade: médio
- Descrição concreto: o rollback é ensaiado com `--skip-safety-backup`, justificado porque "a lógica antiga espera a tabela users" num volume vazio. O comportamento verificado é, portanto, o de um rollback sem backup de segurança. O procedimento que o proprietário executaria, se não houver a opção, não é o ensaiado.
- Cenário de falha concreto: uma regressão na etapa de backup de segurança do `recover.sh` (ou na sua ordem em relação aos renomeações) passa neste ensaio, porque a etapa é saltada.
- Estado: plausível (depende de a documentação de rollback exigir o backup de segurança; não foi lida por restrição do lote)
- Recomendação: ensaiar também a variante com backup de segurança, num volume onde a tabela `users` já exista (por exemplo, a base da atualização), ou documentar explicitamente no teste que a etapa não é coberta por este ensaio.

### L14-21 — Segunda casa criada e nunca usada: o isolamento entre households não é testado
- Ficheiro: scripts/test-upgrade.mjs:139-140 (`other` criado), sem uso posterior
- Área: testes
- Severidade: médio
- Descrição concreta: a variável `other` regista uma segunda casa ("Outra Casa") e não é usada em mais nenhuma linha. O teste lê dados financeiros e de pessoas de uma casa e não verifica que a outra casa não os vê. O AGENTS.md exige testes negativos de isolamento entre households em código que lê dados privados.
- Cenário de falha concreto: uma regressão de filtro por `householdId` nas listagens (contas, lançamentos, faturas, contratos) não é detetada por este ensaio.
- Estado: plausível (confirmado que `other` não é usado; a intenção de isolamento é inferida do nome e da criação)
- Recomendação: após a atualização, pedir com `other` as contas, os contratos e as faturas da primeira casa e exigir 404 ou listas vazias.

### L14-22 — Limite de tentativas: só o primeiro e o último código são verificados
- Ficheiro: scripts/test-upgrade.mjs:597-610
- Área: testes
- Severidade: baixo
- Descrição concreta: `check('um X-Forwarded-For falsificado não contorna o bloqueio', [401, 429], [codes[0], codes.at(-1)])` verifica apenas o primeiro e o último dos 12 pedidos. Um 429 pode vir de qualquer causa, e o teste não confirma que o bloqueio começa a atuar a partir de um número determinado de tentativas, nem que os pedidos intermédios são todos 401 ou 429.
- Cenário de falha concreto: um limitador que só atue a partir da 13.ª tentativa (ou uma resposta 429 de outro componente) passa a verificação.
- Estado: confirmado
- Recomendação: verificar a sequência completa (por exemplo, 401 até ao limite e 429 depois) e o limiar esperado.

### L14-23 — `sql()` usa sempre a versão nova mesmo com a stack antiga em execução; comentários duplicados
- Ficheiro: scripts/test-upgrade.mjs:49-50 (`sql` sempre com `dc(NEW, ...)`), 245, 571, 581 (chamadas com a versão antiga em execução), 78-79 (comentário repetido)
- Área: upgrade
- Severidade: baixo
- Descrição concreto: o helper `sql` ignora a versão ativa e usa `NEW` em todas as chamadas. `migrations()` e `fingerprint(true)` são chamadas com a versão antiga em execução (linhas 245, 571, 581), o que é confuso e depende de `docker compose exec` não validar a imagem. Os comentários das linhas 78 e 79 dizem o mesmo duas vezes. A alias `scalar` (50) é redundante.
- Estado: confirmado
- Recomendação: passar a versão ativa (`ACTIVE` ou a versão corrente) ao helper e remover o comentário repetido.

### L14-24 — Número de migrações esperado é lido do checkout, não da imagem testada
- Ficheiro: scripts/test-upgrade.mjs:253-254
- Área: upgrade
- Severidade: baixo
- Descrição concreto: `readdirSync('apps/api/prisma/migrations')` conta as pastas do checkout atual. A stack testada corre a imagem `HOME_ERP_IMAGE`, que pode ser de outro commit. A verificação "migrações aplicadas" compara um número de outra origem. O caminho também é relativo ao diretório de execução, sem verificação.
- Estado: plausível
- Recomendação: obter o número de migrações da própria imagem (por exemplo, de `prisma migrate status`) ou validar que a imagem corresponde ao checkout.

### L14-25 — Escape incompleto das consultas SQL dentro de `sh -c`
- Ficheiro: scripts/test-upgrade.mjs:49 (`q.replace(/"/g, '\\"')`)
- Área: scripts
- Severidade: baixo
- Descrição concreta: a consulta é colocada entre aspas duplas num `sh -c` remoto. Só as aspas duplas são escapadas; `$`, crase e barra invertida não são. As consultas atuais não contêm esses caracteres, mas qualquer consulta futura com `$` seria expandida pelo shell do contentor.
- Cenário de falha concreto: uma consulta com `$1` ou com crase é reescrita pelo shell dentro do contentor, e a verificação lê um valor diferente do esperado, ou falha de forma pouco clara.
- Estado: plausível (hoje não é atingido)
- Recomendação: passar a consulta por `stdin` (como em `scripts/test-restore-quiescence.mjs`, `sql()`) em vez de a montar na linha de comandos do shell.

---

## Contagem por severidade

- crítico: 1 (L14-01)
- alto: 4 (L14-02, L14-03, L14-04, L14-05)
- médio: 8 (L14-06, L14-09, L14-10, L14-13, L14-15, L14-16, L14-20, L14-21)
- baixo: 12 (L14-07, L14-08, L14-11, L14-12, L14-14, L14-17, L14-18, L14-19, L14-22, L14-23, L14-24, L14-25)

## Notas sobre o que foi descartado

- Credenciais de teste em `test-registration.mjs:15` e `SESSION_SECRET` dummy (linha 19): são valores fictícios de uma base descartável, sem uso fora do teste. Não se reportam como segredo versionado.
- `ENV_FILE` e `BACKUP_HOST_DIR` em `test-upgrade.mjs` e `test-restore-quiescence.mjs`: parecem não usados, mas `dc()` herda `process.env` e `deploy/compose.prod.yaml` lê `${ENV_FILE:-.env}` e `${BACKUP_HOST_DIR:-...}`. São usados indiretamente. Não é achado.
- Guardas por nome de projeto (`home-erp-testq8*`, `home-erp-testupg*`): são guardas fracas (só o nome), mas o cenário real de colisão com uma instalação não foi demonstrado. Não se reporta.
- Os testes não foram executados (restrição de só leitura). Todas as afirmações sobre comportamento em runtime estão marcadas como plausíveis.


## Cobertura: lista de trabalho do dia 4, ficheiro a ficheiro

Estado: **lido por inteiro**, segundo a declaração do subagente do lote indicado. Nenhum ficheiro ficou por ler.

- `.dockerignore` — lote 01 — lido por inteiro
- `.env.example` — lote 01 — lido por inteiro
- `.github/ISSUE_TEMPLATE/bug_report.yml` — lote 01 — lido por inteiro
- `.github/ISSUE_TEMPLATE/config.yml` — lote 01 — lido por inteiro
- `.github/ISSUE_TEMPLATE/feature_request.yml` — lote 01 — lido por inteiro
- `.github/PULL_REQUEST_TEMPLATE.md` — lote 01 — lido por inteiro
- `.github/dependabot.yml` — lote 01 — lido por inteiro
- `.github/workflows/ci.yml` — lote 01 — lido por inteiro
- `.github/workflows/release.yml` — lote 01 — lido por inteiro
- `.husky/pre-commit` — lote 01 — lido por inteiro
- `.husky/pre-commit-integration-tests` — lote 01 — lido por inteiro
- `.prettierignore` — lote 01 — lido por inteiro
- `.prettierrc.json` — lote 01 — lido por inteiro
- `apps/api/package.json` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20260808161251_init/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20260808161500_financial_invariants/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261105090000_account_owner/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261121090000_reporting_rates/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261121100000_exchange_rate_unique_with_rate/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261122090000_instance_settings/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261122120000_budget_lines_per_currency/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261122190145_investments_registry/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261126110000_meal_benefit_cards/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261126150000_contract_terms/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261126180000_people_profiles/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261126200000_bill_payments/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261126210000_financial_calendar/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261126230000_refund_links/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261126240000_access_control/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261126250000_card_credit_carry/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261126260000_bill_adjustments/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261126270000_dismissed_charges/migration.sql` — lote 01 — lido por inteiro
- `apps/api/prisma/migrations/20261126280000_contract_price_versions/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261126290000_imported_record_links/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261126300000_credential_failures/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261213100000_api_readonly_sessions/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261217100000_document_inbox/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261218100000_household_roles_without_admin/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261219100000_benefit_load_validity/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261219100000_import_line_refusal/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261219110000_statement_original_encoding/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261219120000_card_purchase_original_amount/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261219120000_contract_document_url/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261219120000_inbox_review_answer/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261219130000_bill_reading_kind/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261221120000_instance_language/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261222100000_benefit_top_up_links/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261222171222_transfer_pairs/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261222200000_import_confirmation_state/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261223100000_recurring_billing_timing/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261223210000_oauth_remote_mcp/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261223220000_multi_schema_split/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261224100000_mail_accounts/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261224100000_user_avatars/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261224120000_game_deals_free_offer_catalog/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/20261224120000_price_tracking_init/migration.sql` — lote 02 — lido por inteiro
- `apps/api/prisma/migrations/migration_lock.toml` — lote 02 — lido por inteiro
- `apps/api/src/modules/game-deals/README.md` — lote 02 — lido por inteiro
- `apps/api/src/modules/game-deals/domain/free-offer-store.ts` — lote 02 — lido por inteiro
- `apps/api/src/modules/game-deals/domain/free-offer.fixtures.ts` — lote 02 — lido por inteiro
- `apps/api/src/modules/game-deals/domain/free-offer.spec.ts` — lote 02 — lido por inteiro
- `apps/api/src/modules/game-deals/domain/free-offer.ts` — lote 02 — lido por inteiro
- `apps/api/src/modules/game-deals/suppliers/epic/epic-free-games.fixtures.ts` — lote 02 — lido por inteiro
- `apps/api/src/modules/game-deals/suppliers/epic/epic-free-games.spec.ts` — lote 02 — lido por inteiro
- `apps/api/src/modules/game-deals/suppliers/epic/epic-free-games.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/game-deals/suppliers/epic/epic-refresh.spec.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/game-deals/suppliers/epic/epic-refresh.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/game-deals/suppliers/epic/epic-schedule.spec.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/game-deals/suppliers/epic/epic-schedule.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/game-deals/suppliers/free-offer-catalog.prisma-store.spec.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/game-deals/suppliers/free-offer-catalog.prisma-store.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/mail/README.md` — lote 03 — lido por inteiro
- `apps/api/src/modules/mail/domain/mail-access.spec.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/mail/domain/mail-access.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/mail/domain/mail-classification.spec.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/mail/domain/mail-classification.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/README.md` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/application/in-memory-repository.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/application/ports.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/application/price-tracking.service.spec.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/application/price-tracking.service.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/extraction/alert.spec.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/extraction/alert.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/extraction/availability.spec.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/extraction/availability.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/extraction/fetcher.spec.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/extraction/fetcher.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/extraction/index.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/extraction/price.spec.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/extraction/price.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/extraction/robots.spec.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/extraction/robots.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/extraction/safe-url.spec.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/extraction/safe-url.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/extraction/structured-data.spec.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/extraction/structured-data.ts` — lote 03 — lido por inteiro
- `apps/api/src/modules/price-tracking/infrastructure/prisma-price-tracking.repository.ts` — lote 04 — lido por inteiro
- `apps/api/src/modules/price-tracking/jobs/due-items.spec.ts` — lote 04 — lido por inteiro
- `apps/api/src/modules/price-tracking/jobs/due-items.ts` — lote 04 — lido por inteiro
- `apps/api/src/modules/video-downloads/README.md` — lote 04 — lido por inteiro
- `apps/api/src/modules/video-downloads/domain/file-name.spec.ts` — lote 04 — lido por inteiro
- `apps/api/src/modules/video-downloads/domain/file-name.ts` — lote 04 — lido por inteiro
- `apps/api/src/modules/video-downloads/domain/format-selection.spec.ts` — lote 04 — lido por inteiro
- `apps/api/src/modules/video-downloads/domain/format-selection.ts` — lote 04 — lido por inteiro
- `apps/api/src/modules/video-downloads/domain/job-state.spec.ts` — lote 04 — lido por inteiro
- `apps/api/src/modules/video-downloads/domain/job-state.ts` — lote 04 — lido por inteiro
- `apps/api/src/modules/video-downloads/domain/source-url.spec.ts` — lote 04 — lido por inteiro
- `apps/api/src/modules/video-downloads/domain/source-url.ts` — lote 04 — lido por inteiro
- `apps/api/test/cross/error-catalog.spec.ts` — lote 04 — lido por inteiro
- `apps/api/test/cross/input-validation.spec.ts` — lote 04 — lido por inteiro
- `apps/api/test/cross/moved-texts-benefit-cards.spec.ts` — lote 04 — lido por inteiro
- `apps/api/test/cross/quiescence.spec.ts` — lote 04 — lido por inteiro
- `apps/api/test/cross/user-text-codes.spec.ts` — lote 04 — lido por inteiro
- `apps/api/test/integration/access-control.itest.ts` — lote 04 — lido por inteiro
- `apps/api/test/integration/cli-commands.itest.ts` — lote 04 — lido por inteiro
- `apps/api/test/integration/database-guard.spec.ts` — lote 04 — lido por inteiro
- `apps/api/test/integration/database-guard.ts` — lote 04 — lido por inteiro
- `apps/api/test/integration/decorator-helpers.setup.ts` — lote 04 — lido por inteiro
- `apps/api/test/integration/game-deals/free-offer-catalog.itest.ts` — lote 04 — lido por inteiro
- `apps/api/test/integration/global-visibility.itest.ts` — lote 04 — lido por inteiro
- `apps/api/test/integration/helpers.ts` — lote 04 — lido por inteiro
- `apps/api/test/integration/household-today.itest.ts` — lote 04 — lido por inteiro
- `apps/api/test/integration/http/app.ts` — lote 04 — lido por inteiro
- `apps/api/test/integration/http/maintenance-global-routes-http.itest.ts` — lote 04 — lido por inteiro
- `apps/api/test/integration/http/profile-avatar-http.itest.ts` — lote 04 — lido por inteiro
- `apps/api/test/integration/http/remaining-routes-http.itest.ts` — lote 04 — lido por inteiro
- `apps/api/test/integration/input-validation.itest.ts` — lote 05 — lido por inteiro
- `apps/api/test/integration/instance-language.itest.ts` — lote 05 — lido por inteiro
- `apps/api/test/integration/list-cursor.itest.ts` — lote 05 — lido por inteiro
- `apps/api/test/integration/main-bootstrap.itest.ts` — lote 05 — lido por inteiro
- `apps/api/test/integration/maintenance-reconnect.itest.ts` — lote 05 — lido por inteiro
- `apps/api/test/integration/migration-replay.ts` — lote 05 — lido por inteiro
- `apps/api/test/integration/people.itest.ts` — lote 05 — lido por inteiro
- `apps/api/test/integration/price-tracking/isolation.itest.ts` — lote 05 — lido por inteiro
- `apps/api/test/integration/refusal-text.ts` — lote 05 — lido por inteiro
- `apps/api/test/integration/seed-demo.itest.ts` — lote 05 — lido por inteiro
- `apps/api/test/integration/session-logout.itest.ts` — lote 05 — lido por inteiro
- `apps/api/tsconfig.json` — lote 05 — lido por inteiro
- `apps/api/tsconfig.typecheck.json` — lote 05 — lido por inteiro
- `apps/api/vitest.combined.config.ts` — lote 05 — lido por inteiro
- `apps/api/vitest.config.ts` — lote 05 — lido por inteiro
- `apps/api/vitest.decorator-transform.ts` — lote 05 — lido por inteiro
- `apps/api/vitest.integration.config.ts` — lote 05 — lido por inteiro
- `apps/backup-agent/package.json` — lote 05 — lido por inteiro
- `apps/backup-agent/tsconfig.build.json` — lote 05 — lido por inteiro
- `apps/backup-agent/tsconfig.json` — lote 05 — lido por inteiro
- `apps/backup-agent/vitest.config.ts` — lote 05 — lido por inteiro
- `apps/backup-agent/vitest.integration.config.ts` — lote 05 — lido por inteiro
- `apps/instagram-downloader/.dockerignore` — lote 05 — lido por inteiro
- `apps/instagram-downloader/Dockerfile` — lote 05 — lido por inteiro
- `apps/instagram-downloader/README.md` — lote 05 — lido por inteiro
- `apps/instagram-downloader/package.json` — lote 05 — lido por inteiro
- `apps/instagram-downloader/src/download.spec.ts` — lote 05 — lido por inteiro
- `apps/instagram-downloader/src/download.ts` — lote 05 — lido por inteiro
- `apps/instagram-downloader/src/exec-runner.ts` — lote 05 — lido por inteiro
- `apps/instagram-downloader/src/public/app.css` — lote 05 — lido por inteiro
- `apps/instagram-downloader/src/public/app.js` — lote 05 — lido por inteiro
- `apps/instagram-downloader/src/public/index.html` — lote 05 — lido por inteiro
- `apps/instagram-downloader/src/server.spec.ts` — lote 06 — lido por inteiro
- `apps/instagram-downloader/src/server.ts` — lote 06 — lido por inteiro
- `apps/instagram-downloader/src/url.spec.ts` — lote 06 — lido por inteiro
- `apps/instagram-downloader/src/url.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/package.json` — lote 06 — lido por inteiro
- `apps/mcp-server/scripts/smoke.mjs` — lote 06 — lido por inteiro
- `apps/mcp-server/src/config-api-url.spec.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/config-public.spec.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/config.spec.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/config.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/erp-client-validation.spec.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/erp-client.spec.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/erp-client.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/main.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/projections-allowlist.spec.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/projections-read-tools.spec.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/projections.spec.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/projections.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/protected-resource.spec.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/remote-auth.spec.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/server.spec.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/server.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/tools-calendar.spec.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/src/tools.ts` — lote 06 — lido por inteiro
- `apps/mcp-server/tsconfig.build.json` — lote 06 — lido por inteiro
- `apps/mcp-server/tsconfig.json` — lote 06 — lido por inteiro
- `apps/mcp-server/vitest.config.ts` — lote 06 — lido por inteiro
- `apps/web/e2e/coverage-report.mjs` — lote 06 — lido por inteiro
- `apps/web/e2e/playwright.config.ts` — lote 06 — lido por inteiro
- `apps/web/e2e/screens/atencao.spec.ts` — lote 06 — lido por inteiro
- `apps/web/e2e/screens/auth.helper.ts` — lote 06 — lido por inteiro
- `apps/web/e2e/screens/backup.spec.ts` — lote 06 — lido por inteiro
- `apps/web/e2e/screens/beneficios.spec.ts` — lote 07 — lido por inteiro
- `apps/web/e2e/screens/calendario.spec.ts` — lote 07 — lido por inteiro
- `apps/web/e2e/screens/cambio.spec.ts` — lote 07 — lido por inteiro
- `apps/web/e2e/screens/cartoes.spec.ts` — lote 07 — lido por inteiro
- `apps/web/e2e/screens/conciliacao.spec.ts` — lote 07 — lido por inteiro
- `apps/web/e2e/screens/configuracoes-utilizadores.spec.ts` — lote 07 — lido por inteiro
- `apps/web/e2e/screens/contas.spec.ts` — lote 07 — lido por inteiro
- `apps/web/e2e/screens/contracts.spec.ts` — lote 07 — lido por inteiro
- `apps/web/e2e/screens/contratos.spec.ts` — lote 07 — lido por inteiro
- `apps/web/e2e/screens/coverage.fixture.ts` — lote 07 — lido por inteiro
- `apps/web/e2e/screens/dashboard-filtros.spec.ts` — lote 07 — lido por inteiro
- `apps/web/e2e/screens/dashboard.spec.ts` — lote 07 — lido por inteiro
- `apps/web/e2e/screens/documentos.spec.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/familia.spec.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/flows.helper.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/forms.spec.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/importar.spec.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/investimentos.spec.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/jornada.spec.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/login.spec.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/navigation.helper.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/orcamento.spec.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/perfil.spec.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/recorrencias.spec.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/regras.spec.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/relatorio-anual.spec.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/relatorio.spec.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/reset-database.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/reset-password.spec.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/seed.helper.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/servicos.spec.ts` — lote 08 — lido por inteiro
- `apps/web/e2e/screens/transactions.spec.ts` — lote 09 — lido por inteiro
- `apps/web/e2e/screens/viewer.helper.ts` — lote 09 — lido por inteiro
- `apps/web/e2e/tsconfig.json` — lote 09 — lido por inteiro
- `apps/web/package.json` — lote 09 — lido por inteiro
- `apps/web/tsconfig.json` — lote 09 — lido por inteiro
- `apps/web/vite.config.ts` — lote 09 — lido por inteiro
- `compose.yaml` — lote 09 — lido por inteiro
- `deploy/.env.example` — lote 09 — lido por inteiro
- `deploy/Dockerfile.api` — lote 09 — lido por inteiro
- `deploy/Dockerfile.backup-agent` — lote 09 — lido por inteiro
- `deploy/Dockerfile.web` — lote 09 — lido por inteiro
- `deploy/api-entrypoint.sh` — lote 09 — lido por inteiro
- `deploy/check-prod-deps.mjs` — lote 09 — lido por inteiro
- `deploy/compose.build.yaml` — lote 09 — lido por inteiro
- `deploy/compose.prod.yaml` — lote 09 — lido por inteiro
- `deploy/infisical/README.md` — lote 09 — lido por inteiro
- `deploy/infisical/agent-config-home-erp.yaml` — lote 09 — lido por inteiro
- `deploy/infisical/home-erp-backup-agent.env.tmpl` — lote 09 — lido por inteiro
- `deploy/infisical/home-erp.env.tmpl` — lote 09 — lido por inteiro
- `deploy/mitigations/sec-001-0.3.0/compose.yaml` — lote 09 — lido por inteiro
- `deploy/mitigations/sec-001-0.3.0/nginx.conf` — lote 09 — lido por inteiro
- `deploy/mitigations/sec-001-0.3.0/verify.sh` — lote 09 — lido por inteiro
- `deploy/mitigations/xff-0.3.0/compose.yaml` — lote 09 — lido por inteiro
- `deploy/mitigations/xff-0.3.0/nginx.conf` — lote 09 — lido por inteiro
- `deploy/mitigations/xff-0.3.0/verify.sh` — lote 09 — lido por inteiro
- `deploy/nginx.conf` — lote 09 — lido por inteiro
- `deploy/scripts/add-agent-token.sh` — lote 09 — lido por inteiro
- `deploy/scripts/backup.sh` — lote 09 — lido por inteiro
- `deploy/scripts/gen-secrets.sh` — lote 09 — lido por inteiro
- `deploy/scripts/lib.sh` — lote 09 — lido por inteiro
- `deploy/scripts/reconcile-access.sql` — lote 09 — lido por inteiro
- `deploy/scripts/recover.sh` — lote 09 — lido por inteiro
- `deploy/scripts/restore-full.sh` — lote 10 — lido por inteiro
- `deploy/scripts/restore-isolated.sh` — lote 10 — lido por inteiro
- `deploy/scripts/restore-live.sh` — lote 10 — lido por inteiro
- `deploy/scripts/verify-backup.sh` — lote 10 — lido por inteiro
- `deploy/security-headers.conf` — lote 10 — lido por inteiro
- `deploy/themes-examples/alto-contraste.css` — lote 10 — lido por inteiro
- `deploy/themes/.gitkeep` — lote 10 — lido por inteiro
- `deploy/web-entrypoint.d/10-home-erp-config.sh` — lote 10 — lido por inteiro
- `eslint.config.mjs` — lote 10 — lido por inteiro
- `package.json` — lote 10 — lido por inteiro
- `packages/i18n/package.json` — lote 10 — lido por inteiro
- `packages/i18n/tsconfig.json` — lote 10 — lido por inteiro
- `pnpm-workspace.yaml` — lote 10 — lido por inteiro
- `scripts/audit-functional.mjs` — lote 10 — lido por inteiro
- `scripts/ci-backup.sh` — lote 10 — lido por inteiro
- `scripts/ci-integration.sh` — lote 10 — lido por inteiro
- `scripts/ci-run.sh` — lote 10 — lido por inteiro
- `scripts/ci-scope.sh` — lote 10 — lido por inteiro
- `scripts/coverage-by-module.mjs` — lote 10 — lido por inteiro
- `scripts/e2e/README.md` — lote 10 — lido por inteiro
- `scripts/e2e/audit.js` — lote 10 — lido por inteiro
- `scripts/e2e/browser.mjs` — lote 10 — lido por inteiro
- `scripts/e2e/run.mjs` — lote 10 — lido por inteiro
- `scripts/i18n/check-hardcoded-text.mjs` — lote 11 — lido por inteiro
- `scripts/i18n/check-hardcoded-text.test.mjs` — lote 11 — lido por inteiro
- `scripts/i18n/exceptions.json` — lote 11 — lido por inteiro
- `scripts/lib/client.mjs` — lote 11 — lido por inteiro
- `scripts/release/api-image.test.mjs` — lote 11 — lido por inteiro
- `scripts/release/check.mjs` — lote 11 — lido por inteiro
- `scripts/release/ci-scope.test.mjs` — lote 11 — lido por inteiro
- `scripts/release/ci-workflow.test.mjs` — lote 11 — lido por inteiro
- `scripts/release/compose-config.test.mjs` — lote 11 — lido por inteiro
- `scripts/release/integration-gate.test.mjs` — lote 11 — lido por inteiro
- `scripts/release/lib.mjs` — lote 11 — lido por inteiro
- `scripts/release/lib.test.mjs` — lote 11 — lido por inteiro
- `scripts/release/manifest.mjs` — lote 11 — lido por inteiro
- `scripts/release/nginx-config.test.mjs` — lote 11 — lido por inteiro
- `scripts/release/notes.mjs` — lote 11 — lido por inteiro
- `scripts/release/packages.mjs` — lote 11 — lido por inteiro
- `scripts/release/prisma-config.test.mjs` — lote 11 — lido por inteiro
- `scripts/release/restore-readiness.test.mjs` — lote 11 — lido por inteiro
- `scripts/release/secret-scan.test.mjs` — lote 11 — lido por inteiro
- `scripts/release/set-version.mjs` — lote 11 — lido por inteiro
- `scripts/release/skills.test.mjs` — lote 11 — lido por inteiro
- `scripts/secret-scan.sh` — lote 11 — lido por inteiro
- `scripts/smoke-test-account-card-management.sh` — lote 11 — lido por inteiro
- `scripts/smoke-test-analysis.sh` — lote 11 — lido por inteiro
- `scripts/smoke-test-benefit-cards.mjs` — lote 12 — lido por inteiro
- `scripts/smoke-test-calendar.mjs` — lote 12 — lido por inteiro
- `scripts/smoke-test-categorization.sh` — lote 12 — lido por inteiro
- `scripts/smoke-test-contracts.mjs` — lote 12 — lido por inteiro
- `scripts/smoke-test-e2e-multicurrency.sh` — lote 12 — lido por inteiro
- `scripts/smoke-test-import-brazil.sh` — lote 12 — lido por inteiro
- `scripts/smoke-test-import.sh` — lote 12 — lido por inteiro
- `scripts/smoke-test-investments.sh` — lote 12 — lido por inteiro
- `scripts/smoke-test-isolation.mjs` — lote 12 — lido por inteiro
- `scripts/smoke-test-null-patch.mjs` — lote 12 — lido por inteiro
- `scripts/smoke-test-people.mjs` — lote 12 — lido por inteiro
- `scripts/smoke-test-refunds.mjs` — lote 12 — lido por inteiro
- `scripts/smoke-test-transfer-pairing.sh` — lote 12 — lido por inteiro
- `scripts/smoke-test.sh` — lote 13 — lido por inteiro
- `scripts/test-archive-members.sh` — lote 13 — lido por inteiro
- `scripts/test-backup-consistency.mjs` — lote 13 — lido por inteiro
- `scripts/test-backup-manifest.sh` — lote 13 — lido por inteiro
- `scripts/test-backup-restore.mjs` — lote 13 — lido por inteiro
- `scripts/test-bkp013-leftovers.sh` — lote 13 — lido por inteiro
- `scripts/test-bkp015-locking.sh` — lote 13 — lido por inteiro
- `scripts/test-bkp021-collision.sh` — lote 13 — lido por inteiro
- `scripts/test-bkp021-order.sh` — lote 13 — lido por inteiro
- `scripts/test-bkp021-regression.sh` — lote 13 — lido por inteiro
- `scripts/test-boot-guard.mjs` — lote 13 — lido por inteiro
- `scripts/test-deploy-network.sh` — lote 13 — lido por inteiro
- `scripts/test-deploy-nginx.sh` — lote 13 — lido por inteiro
- `scripts/test-login-mitigation.mjs` — lote 13 — lido por inteiro
- `scripts/test-registration.mjs` — lote 14 — lido por inteiro
- `scripts/test-restore-cleanup.mjs` — lote 14 — lido por inteiro
- `scripts/test-restore-concurrency.mjs` — lote 14 — lido por inteiro
- `scripts/test-restore-quiescence.mjs` — lote 14 — lido por inteiro
- `scripts/test-restore-reconcile-admin.sh` — lote 14 — lido por inteiro
- `scripts/test-restore-recovery.mjs` — lote 14 — lido por inteiro
- `scripts/test-upgrade.mjs` — lote 14 — lido por inteiro
