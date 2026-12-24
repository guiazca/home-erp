# Revisão sénior do código — dezembro de 2026

Revisão completa do código do Home ERP, pedida pelo proprietário a 24/12/2026 e
dividida por quatro dias. O resultado é um relatório. **Nada é corrigido aqui:**
nenhum código, teste ou configuração foi alterado por esta revisão.

## Estado

| Dia | Data | Área | Estado | Documento |
| --- | --- | --- | --- | --- |
| 1 | 24/12/2026 | Finanças e cálculo monetário; importação | **Feito** | [01-financas-e-importacao.md](01-financas-e-importacao.md) |
| 2 | 25/12/2026 | Autenticação, autorização, isolamento entre households, backup e restauro (inclui `apps/backup-agent`) | Por fazer | — |
| 3 | 26/12/2026 | `apps/web` e `packages/i18n` | Por fazer | — |
| 4 | 27/12/2026 | Qualidade transversal dos testes e E2E, infraestrutura/CI/Docker/scripts, `apps/mcp-server`, estrutura e arquitetura, consolidação | Por fazer | — |

## Commit revisto

| Dia | `origin/main` |
| --- | --- |
| 1 | `8c52a2562464823aa13803e32012f82124831105` |

Cada dia revê a `main` desse dia. Se a `main` avançar entre dias, os achados de dias
anteriores referem-se ao commit indicado na tabela.

## Método

- Dois subagentes por dia, em paralelo, a ler o código numa worktree própria. Recebem
  o código e as regras do projeto, não conclusões.
- A sessão principal relê no código os achados de severidade crítica e alta antes de
  os incluir, e marca cada achado como confirmado ou plausível.
- A suite de testes **não é executada**; a qualidade dos testes é avaliada por leitura.
- Regras de referência: [AGENTS.md](../../../AGENTS.md),
  [padrão de engenharia](../../engineering/01-engineering-standard.md),
  [invariantes de segurança](../../constitution/03-security-invariants.md) e os
  [ADR](../../decisions/).

## Resumo do dia 1

Nenhum achado crítico. Três achados altos:

- **FIN-01** — corrigir uma despesa desfaz em silêncio o pagamento da fatura e a
  ligação à cobrança recorrente (o guard testa uma coluna que já ninguém escreve).
- **IMP-R01** — reler a pré-visualização de um lote OFX/PDF mostra erros falsos em
  linhas válidas (confirmado por leitura, não executado; sem impacto em dinheiro).
- **IMP-R02** — um OFX com várias contas ou extratos é fundido numa só conta.

Mais 28 achados de finanças, 18 de importação e 15 sobre a qualidade dos testes, a
maioria de severidade média ou baixa.

## O que ficou por cobrir no dia 1

- **Investimentos** (`fin/investments/`) não foram lidos.
- Não lidos em finanças: `calendar/events.ts`, `occurrences.ts`, `annual-report.ts`,
  `export-csv.ts` (quase todo), `three-level-audit.ts`, `contract-terms.ts`,
  `lock-in.ts`, `consumption-series.ts`, `benefit-expiry.ts`,
  `benefit-top-up-matching.ts`, `divergence-context.ts`, `qr-fiscal.ts`, fornecedores.
- Lidos só em parte: caixa de entrada, calendário, auditoria de contratos,
  categorização, caixa de documentos.
- O esquema Prisma e as migrations foram vistos por pesquisa dirigida, não linha a linha.
- A maior parte dos testes unitários e de integração foi vista só por título ou excerto.
- Nove ADR da área não foram lidos (lista no documento do dia 1).

A lista completa do que foi lido, lido em parte, não lido e não verificado está na
secção 6 do [documento do dia 1](01-financas-e-importacao.md).

## Pontos passados para os dias seguintes

- **Dia 2:** se escritas por token de API ou MCP ficam registadas na auditoria de
  finanças como `HUMAN` (FIN-16).
- **Dia 3:** como o frontend trata os erros da pré-visualização relida (IMP-R01) e as
  linhas marcadas como prováveis duplicadas (IMP-R04).
- **Dia 4:** se o smoke de isolamento corre em CI; acesso direto de finanças a
  tabelas do núcleo (`household`, `auditEvent`); estilo de specs com mock que
  reimplementam a consulta.
