# Testes de integração (`*.itest.ts`)

Testes contra **PostgreSQL real**, em `test/integration/`. Cobrem o que os testes unitários
com Prisma simulado não conseguem provar: concorrência, transações, restrições da base e as
rotas HTTP com a configuração de `src/main.ts`.

## Onde correm

- **CI** (`.github/workflows/ci.yml`, job `integration`): quatro *shards* em paralelo, cada um
  com o seu PostgreSQL 17 e os seus ficheiros (`vitest --shard`). Antes dos testes, o
  `scripts/ci-integration.sh` aplica as migrações a uma base vazia e verifica com
  `prisma migrate diff --exit-code` que dão exatamente o esquema. O script recusa correr fora
  do GitHub Actions.
- **Local**: só com uma base descartável sua (ver abaixo). O *hook* de pré-commit
  (`.husky/pre-commit-integration-tests`) corre um subconjunto quando `TEST_DATABASE_URL` está
  definido; sem ela, salta.

## Guarda da base

`TEST_DATABASE_URL` tem de cumprir **as duas** condições, ou os testes recusam correr
(`test/integration/database-guard.ts`, com teste unitário em `database-guard.spec.ts`):

1. o anfitrião é de loopback: `127.0.0.1`, `localhost` ou `::1`;
2. o nome da base termina em `_it`.

Estes testes criam e apagam dados e alguns fazem `TRUNCATE` ou terminam ligações. Nunca os
aponte à base de desenvolvimento nem a um servidor remoto.

## Correr localmente

```bash
# 1. Base descartável, só em loopback, de preferência em tmpfs
docker run -d --name home-erp-test-<tarefa> -e POSTGRES_USER=homeerp \
  -e POSTGRES_PASSWORD=<gerada> -e POSTGRES_DB=homeerp_it --tmpfs /var/lib/postgresql/data \
  -p 127.0.0.1:5447:5432 postgres:17-alpine

# 2. Migrações (URL explícito, nunca o do .env)
cd apps/api
DATABASE_URL="postgresql://homeerp:<pw>@127.0.0.1:5447/homeerp_it?schema=public" pnpm exec prisma migrate deploy

# 3. Testes (o cliente Prisma tem de estar gerado: pnpm db:generate)
TEST_DATABASE_URL="postgresql://homeerp:<pw>@127.0.0.1:5447/homeerp_it?schema=public" pnpm test:integration

# Um ficheiro
TEST_DATABASE_URL=... pnpm exec vitest run -c vitest.integration.config.ts test/integration/http/backup-http.itest.ts

# Cobertura (medição; não é critério de aprovação)
TEST_DATABASE_URL=... pnpm test:coverage:integration
```

No fim, remova o contentor com `docker rm -f -v <nome>`.

**Não correr a suite enquanto outro processo regenera o cliente Prisma** (`prisma generate`,
por exemplo `pretest` de outro *worktree* que partilhe `node_modules`): o motor fica
temporariamente truncado e ficheiros a meio carregam com erro. O `seed-demo.itest.ts` **não**
regenera o cliente.

## Escrever um teste novo

- Um ficheiro por tema: `test/integration/<tema>.itest.ts`, ou `test/integration/http/<tema>-http.itest.ts`
  para rotas HTTP (usa `startApp`, `signUp` e `openRegistration` de `http/app.ts`).
- Casas novas por teste (`makeHousehold` ou `signUp`): a base é partilhada entre ficheiros e
  não é limpa entre eles.
- Dados sintéticos apenas: domínio `.test` ou `.example`, nomes e montantes inventados.
- Montantes: texto decimal, nunca `Number`. Somas exatas com `sumAmounts` e comparações com
  `fixedAmount` (`helpers.ts`), conforme ADR-0013.
- Mensagens de recusa: leia-as do catálogo com `refusalText`/`refusalOf` (ADR-0036), nunca de
  `String(erro)`.
- Isolamento: quando a rota lê ou escreve dados privados, inclua um teste com um id de outra casa.
  A resposta esperada é 404, e nada pode ser escrito.
- Integrações externas (agente de *backup*, por exemplo) são substituídas por um gravador
  (`BackupService.fetchImpl`); nenhum teste contacta serviços reais.

## Nomes de testes

Descrevem o comportamento protegido, não a história do defeito. O identificador do defeito
(IMP-009, CON-001) pode aparecer no nome do `describe`, e a história fica no comentário do
cabeçalho do ficheiro.
