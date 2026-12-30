# Cobertura dos testes — estado atual

**Atualizado:** 30/12/2026 (medição para a 2.0.0, [secção própria](#medição-de-30122026-versão-200)); antes, 13/12/2026 (medição de cobertura, secção própria; antes, 27/11/2026, com a DE-4). Descreve o que **existe**, não o que se exige: as
exigências estão no [Engineering Standard](01-engineering-standard.md#3-testes) e
nos [invariantes de segurança](../constitution/03-security-invariants.md). Quem
mudar o que corre no CI ou na release atualiza esta página.

## O que o CI corre

Definido em [`ci.yml`](../../.github/workflows/ci.yml); a escolha pelo que mudou
está em [`ci-scope.sh`](../../scripts/ci-scope.sh).

| Verificação | Quando |
| --- | --- |
| *Secret scan*, coerência de release e testes de release | sempre |
| Lint, *typecheck*, testes unitários e build | quando há código |
| Integração em PostgreSQL, migrations e *drift* do *schema* | quando mudam a API, as dependências ou o próprio CI |
| Integração do agente de backup (Docker e PostgreSQL descartáveis, dados sintéticos) | quando mudam o agente, os *scripts* de backup, restauro ou recuperação, a imagem ou as dependências partilhadas; nunca por alterações só de documentação |

O passo de integração é o *script* [`ci-integration.sh`](../../scripts/ci-integration.sh),
que o CI e a release partilham e que só corre no GitHub Actions.

A integração do agente de backup é o *script* [`ci-backup.sh`](../../scripts/ci-backup.sh),
também partilhado com a release. Cobre: consistência de um backup que diz ter
corrido (BKP-001, BKP-002), restauro que falha ou é interrompido (BKP-007, BKP-010),
dois restauros no mesmo segundo (BKP-021),
limpeza do ensaio de restauro, manifesto do conjunto (RV-04) e exclusão mútua entre
operações (BKP-015, bloqueio, com os *scripts* reais de restauro e backup). Não repete a suite inteira. Corre com um
`flock` presente: sem ele, o *script* para, em vez de passar sem testar o bloqueio.
Limitações: não mede minutos de CI (ainda não foi medido); não cobre restauro em
produção nem dados reais, que estão fora do âmbito por decisão.

A [release](../../.github/workflows/release.yml) verifica, no *commit* que vai
publicar: *secret scan*, lint, *typecheck*, testes unitários e de release e,
**sempre**, o passo de integração (migrations numa base vazia, *drift* e testes).
Nada se publica se falhar. Esta versão da verificação **ainda não foi exercitada
numa release**.

Os ensaios de backup (acima) correm no CI e na release. Os *smokes*, o varrimento de
isolamento e o *browser* continuam **manuais**: não correm no CI nem na release.

## Isolamento por household (invariante I1)

O requisito está no
[I1](../constitution/03-security-invariants.md#i1--isolamento-por-household) e esta
página não o altera. **Cobertura real:** há testes negativos entre households em
várias áreas, unitários e de integração, **sem percorrer todos os endpoints**. O CI
corre os unitários quando há código e a integração nas condições da tabela. O
varrimento rota a rota (`pnpm smoke:isolation`) é **manual**.

## Medição de cobertura (ferramenta)

Ferramenta: `@vitest/coverage-v8` **3.2.7**, igual ao `vitest` do lockfile, em
`apps/api`, `apps/web` e `apps/backup-agent`. Serve para **medir**: não há limiar
mínimo, não bloqueia o CI e não é critério de aprovação. A validação continua
orientada a critérios ([Standard 3.0](01-engineering-standard.md#30-coverage-driven-validation),
[ADR-0031](../decisions/ADR-0031-medicao-de-cobertura.md)).

### Comandos

Na raiz do repositório, depois de `pnpm install`:

```bash
# API: unitários (corre o prisma generate antes)
pnpm --filter @home-erp/api test:coverage

# API: integração (exige TEST_DATABASE_URL, ver abaixo)
pnpm --filter @home-erp/api test:coverage:integration

# API: unitários + integração numa só execução, cobertura combinada (exige TEST_DATABASE_URL)
pnpm --filter @home-erp/api test:coverage:combined

# Web (componentes) e backup-agent (unitários)
pnpm --filter @home-erp/web test:coverage
pnpm --filter @home-erp/backup-agent test:coverage

# Resumo por módulo, em Markdown (profundidade 1 = pasta sob src/)
node scripts/coverage-by-module.mjs apps/api/coverage/unit/coverage-summary.json 1
node scripts/coverage-by-module.mjs apps/api/coverage/integration/coverage-summary.json 1
node scripts/coverage-by-module.mjs apps/api/coverage/combined/coverage-summary.json 1
node scripts/coverage-by-module.mjs apps/web/coverage/coverage-summary.json 1
node scripts/coverage-by-module.mjs apps/backup-agent/coverage/coverage-summary.json 1
```

Cada execução imprime o resumo global no terminal e escreve, em `coverage/` na app
(ignorado pelo Git):

- `index.html`: relatório navegável, por pasta e por ficheiro;
- `coverage-final.json`: cobertura detalhada por ficheiro;
- `coverage-summary.json`: totais por ficheiro, o que o script por módulo lê.

Na API, cada modo tem a sua pasta: `coverage/unit`, `coverage/integration` e
`coverage/combined`.

### Integração e base de dados

A integração exige um PostgreSQL **descartável**: `TEST_DATABASE_URL` tem de apontar
a uma base cujo nome termina em `_it` (o helper recusa as restantes). Ver
[INTEGRATION_TESTS.md](../../apps/api/INTEGRATION_TESTS.md). Não usar a base de
desenvolvimento `homeerp`.

A combinada corre com `--no-file-parallelism`, já no script. Os ficheiros de
integração partilham uma base: o teste de reconexão (`maintenance-reconnect.itest.ts`)
termina todas as ligações da base e o estado de administrador é partilhado. Em
paralelo, esses ficheiros colidem entre si. Medido a 13/12/2026: com paralelismo, 14
testes de integração falharam; em série, todos passam.

### O que entra na medição

- **Todo o código de produção** (`src/**/*.ts`, no web `src/**/*.{ts,tsx}`), incluindo
  ficheiros que nenhum teste carrega: o Vitest 3 inclui-os por omissão (`all: true`)
  e aparecem com 0%.
- **Excluídos, por serem testes:** `*.spec.ts` na API e no backup-agent;
  `*.test.{ts,tsx}` no web.
- **Excluído, por ser utilitário só de testes:** `src/test-utils.tsx` no web.
- **Não excluídos** (são código de produção, medidos com 0% quando não testados):
  `main.ts` (arranque da API e do backup-agent), `cli/` da API e `compat-cli.ts`.
- **Fora da medição:** `prisma/`, `scripts/` da raiz, os testes de *smoke* e
  *e2e* em `scripts/` e os testes `node:test` de `scripts/release/`, porque não são
  Vitest.

### Leitura

- A cobertura de linhas mostra o que foi **executado**, não que um critério foi
  **verificado**. A lista de critérios e os testes que os demonstram continuam a ser
  o método ([skill `home-erp-coverage-gaps`](../../skills/home-erp-coverage-gaps/SKILL.md)).
- O web não tem suíte de integração: a medição web é de componentes e unitários.
- Os números dependem da base de dados disponível: a integração só entra com
  `TEST_DATABASE_URL` definida.
- **Funções: ler a combinada, não a integração isolada.** Um ficheiro que a execução
  não carrega aparece no `coverage-final.json` com um único registo
  `(empty-report)`, em vez da lista real de funções, e as sentenças ficam a zero. Na
  medição de 13/12/2026 são 61 ficheiros na integração (152 funções reais que não
  entram no denominador) e 5 na unitária e na combinada (`main.ts`, `cli/*`,
  `shared/page-query.dto.ts`). Por isso a integração isolada mostra 75,74% de funções
  (634/837), contra 73,66% (730/991) na combinada, e o denominador corrigido da integração
  seria 989 (64,1%). Os dois restantes desvios são de `imports/csv-parser.ts` (23 contra
  25 funções). Os registos placeholder também explicam 100% de funções em `cli/`, com 0%
  de linhas. As linhas não sofrem o efeito: o denominador de sentenças é igual nas três
  execuções (16431).

### Medição de 30/12/2026 (versão 2.0.0)

Linhas executadas, em percentagem, antes e depois dos testes acrescentados para a
versão 2.0.0. Combinada: unitários e integração da API somados.

| Área | API unitários | API integração | API combinada | Web |
| --- | --- | --- | --- | --- |
| Financeiro | 64,8 → 64,8 | 95,1 → 95,4 | 98,3 → 98,6 | 95,9 → 96,5 |
| Central de e-mails | 80,5 → 80,2 | 83,9 → 83,9 | 98,3 → 98,5 | 96,8 → 99,6 |
| Seguidor de preços | 93,5 → 93,5 | 67,0 → 73,2 | 98,4 → 98,6 | 98,8 → 99,4 |
| Descarregador de vídeos | 94,6 → 94,6 | 18,1 → 44,5 | 95,8 → 97,3 | 75,7 → 77,0 |
| Jogos grátis | 93,8 → 89,2 | 18,1 → 27,9 | 97,5 → 98,5 | 100 → 100 |
| Plataforma (entrada, perfil, utilizadores) | 73,6 → 74,1 | 87,7 → 89,1 | 96,3 → 96,9 | 98,2 → 98,8 |
| **Total** | 72,2 → 72,3 | 85,2 → 87,3 | 97,7 → 98,2 | 92,2 → 92,9 |

A parte web dos vídeos que falta são *stories* do Storybook. O «antes» é o do *commit*
`e2e97e4`; entre as duas medições entrou código novo, e por isso um valor pode descer.

### Testes de ecrã (Playwright)

`apps/web/e2e/screens` percorre a aplicação num *browser*, com a API e uma base
descartável, e inclui as aplicações novas (e-mails, preços, vídeos, jogos grátis e o
ecrã de aplicações). Continua **fora do CI**: quem muda um ecrã corre o ficheiro desse
ecrã. A 30/12/2026, 12 testes estavam desatualizados por ninguém os correr.

O que nenhum teste automático prova: Gmail, lojas, sites de vídeo e Epic verdadeiros
(são sempre simulados) e a instalação num telemóvel real.
