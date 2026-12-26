# 02 — Inventário do módulo financeiro

Referência: `origin/main` em `0f8d6547`. Contagens obtidas por script sobre a worktree (ficheiros
`.ts` e `.tsx`, linhas físicas). A coluna «Rotas» conta decoradores `@Get/@Post/@Put/@Patch/@Delete`
nos controllers.

## 1. Tecnologia

| Peça | Onde | Tecnologia |
| --- | --- | --- |
| API | `apps/api` | NestJS, Prisma 6, PostgreSQL 17, `decimal.js`, vitest |
| Web | `apps/web` | React, react-query, vitest (jsdom), Playwright para E2E |
| Servidor MCP | `apps/mcp-server` | cliente HTTP da API, só leitura, só loopback |
| Catálogo de textos | `packages/i18n` | catálogo partilhado |
| Outras aplicações | `apps/backup-agent`, `apps/instagram-downloader` | fora do âmbito financeiro |
| Monorepo | raiz | pnpm workspaces |

## 2. Backend: submódulos de `apps/api/src/modules/finance/`

| Submódulo | Ficheiros de produção | Linhas | Ficheiros `*.spec.ts` | Rotas | Grupo que o reviu |
| --- | --- | --- | --- | --- | --- |
| `accounts` | 3 | 559 | 3 | 7 | 1 |
| `benefit-cards` | 5 | 1714 | 4 | 14 | 2 |
| `bills` | 4 | 1113 | 6 | 9 | 2 |
| `budgets` | 3 | 462 | 2 | 4 | 1 |
| `calendar` | 7 | 1447 | 4 | 10 | 2 |
| `cards` | 4 | 1006 | 6 | 9 | 2 |
| `categories` | 2 | 174 | 2 | 4 | 1 |
| `categorization` | 5 | 266 | 3 | 4 | 1 |
| `contracts` | 11 | 2025 | 15 | 11 | 2 |
| `dashboard` | 2 | 433 | 2 | 1 | 3 |
| `documents` | 4 | 446 | 6 | 4 | 3 |
| `exchange-rates` | 4 | 271 | 2 | 2 | 1 |
| `imports` | 21 | 4339 | 28 | 5 | 3 |
| `inbox` | 4 | 905 | 6 | 6 | 3 |
| `investments` | 5 | 567 | 2 | 13 | 2 |
| `ledger` | 2 | 384 | 3 | 0 | 1 |
| `providers` | 3 | 215 | 3 | 4 | 2 |
| `recurring` | 9 | 1603 | 11 | 8 | 2 |
| `refunds` | 7 | 959 | 4 | 4 | 1 |
| `reports` | 7 | 1345 | 7 | 6 | 3 |
| `transactions` | 4 | 2140 | 13 | 13 | 1 (e 2 em parte) |
| `transfers` | 4 | 721 | 2 | 3 | 1 |
| **Total** | **120** | **23 094** | **134** | **141** | |

O maior ficheiro é `transactions/transactions.service.ts`, com 1751 linhas (FIN-031).

## 3. Backend: código transversal usado pelo financeiro

| Pasta | Ficheiros | Linhas | `*.spec.ts` | Revisto |
| --- | --- | --- | --- | --- |
| `src/shared` (dinheiro, datas, validação, idempotência, auditoria) | 17 | 923 | 10 | sim (grupos 1 e 4) |
| `src/platform/auth` | 19 | 2030 | 16 | em parte: guard, papéis, credenciais de API |
| `src/platform/http` (erros, correlação, middlewares) | 6 | 561 | 23 | em parte |
| `src/platform/attachments` | 4 | 346 | 4 | em parte |
| `src/platform/storage` | 7 | 373 | 5 | em parte |
| `src/platform/jobs` | 3 | 157 | 2 | sim |
| `src/platform/config` | 1 | 128 | 1 | sim |
| `src/platform/visibility` | 1 | 108 | 1 | sim |
| `src/platform/prisma` | 3 | 114 | 0 | sim |
| `src/platform/cli` | 6 | 445 | 3 | sim (nenhum comando toca em dados financeiros) |
| `src/platform/people` | 8 | 566 | 8 | em parte |
| `src/platform/oauth` | 5 | 807 | 3 | **não**, exceto excertos |
| `src/platform/backup`, `maintenance`, `system`, `health`, `instance` | 16 | 879 | 6 | **não** |

## 4. Base de dados

| Elemento | Onde | Dimensão |
| --- | --- | --- |
| Schema financeiro | `apps/api/prisma/finance.prisma` | 1520 linhas |
| Schema de plataforma | `apps/api/prisma/core.prisma` | 469 linhas |
| Outros schemas | `mail.prisma`, `price-tracking.prisma`, `video-downloads.prisma`, `schema.prisma` | 212 linhas, fora do âmbito |
| Migrations | `apps/api/prisma/migrations/` | 50 aplicadas sem erro numa base vazia |
| Seed de demonstração | `apps/api/prisma/seed.ts` | lido até à linha 136 |

Entidades financeiras principais: `FinancialAccount`, `Transaction`, `Posting`, `TransactionRevision`,
`Category`, `Merchant`, `Card`, `CardStatement`, `InstallmentPlan`, `Installment`,
`TransactionRefundLink`, `TransferPair`, `Budget`, `BudgetLine`, `ReportingRate`, `ExchangeRate`,
`CategorizationRule`, `ImportBatch`, `ImportedRecord`, `ImportedRecordLink`, `ReviewItem`,
`DocumentInboxItem`, `Provider`, `Contract`, `Bill`, `BillPayment`, `BillAdjustment`,
`RecurringRule`, `ExpectedCharge`, eventos manuais de calendário, carteiras e ativos de investimento.
Na plataforma: `AuditEvent`, `FileObject`, `Attachment`, e as estruturas `outbox_events` e `jobs`,
sem uso (FIN-030).

## 5. Frontend

| Elemento | Onde | Dimensão |
| --- | --- | --- |
| Ecrãs e componentes financeiros | `apps/web/src/modules/finance/` | 62 ficheiros, 14 255 linhas |
| Testes de componente | mesma pasta, `*.test.ts(x)` | 131 ficheiros |
| Cliente HTTP, dinheiro, datas, permissões | `apps/web/src/lib/` | `api.ts` (936 linhas), `amount.ts` (202), `format.ts` (212) e outros |
| Testes E2E | `apps/web/e2e/screens/*.spec.ts` | 30 ficheiros, 256 testes |

Ecrãs: movimentos, contas, cartões, reembolsos, dashboard, orçamento, relatório mensal e anual,
câmbios, regras de categorização, emparelhamento de transferências, atenção (inbox), recorrências,
calendário e obrigações fiscais, serviços e faturas, contratos, cartões de benefício, importação de
extratos, documentos por rever, investimentos. Não há ecrã de gestão de categorias.

## 6. Servidor MCP

`apps/mcp-server/src/`: `tools.ts`, `erp-client.ts`, `projections.ts`, `server.ts`, `config.ts`,
`main.ts`. Lidos `tools.ts` e `erp-client.ts`; não lidos `server.ts`, `config.ts` e `projections.ts`.
Três das ferramentas chamam rotas que a credencial de API não pode usar (FIN-008).

## 7. Trabalhos em segundo plano

| Trabalho | Onde | O que faz |
| --- | --- | --- |
| Reposição de cobranças previstas | `recurring/charge-top-up.ts` | gera as cobranças futuras das regras |
| Confirmação de importação | `imports/imports.service.ts:424-502` | confirma um lote em segundo plano, no mesmo processo |
| Recolha de ficheiros órfãos | `platform/storage/orphan-collector.ts` | apaga ficheiros sem referência, com carência de 24 h |
| Verificações da inbox | `POST /finance/inbox/run-checks` | corre a pedido, não agendado |

Não há fila nem processo trabalhador separado; ver FIN-034.

## 8. Testes

| Conjunto | Ficheiros | Testes | Resultado nesta auditoria |
| --- | --- | --- | --- |
| API, unitários | 272 | 2258 (+1 `todo`) | todos passam |
| API, integração (PostgreSQL real) | 129 | 1154 | todos passam |
| Web, unitários e de componente | 194 | 1430 | todos passam |
| Servidor MCP | 12 | 70 | todos passam |
| E2E (Playwright) | 30 | 256 | **não executados** |

Pormenor em [12-TEST-COVERAGE-REVIEW.md](12-TEST-COVERAGE-REVIEW.md).

## 9. Documentação existente

`docs/decisions/` (59 ficheiros, ADR), `docs/operations/` (guias por funcionalidade, citados nos
achados), `docs/constitution/03-security-invariants.md`, `docs/engineering/01-engineering-standard.md`.
`docs/reports/` e as auditorias anteriores **não foram lidos**, de propósito, para manter a
independência desta auditoria.

## 10. O que não foi revisto

Ver a lista completa em [00-AUDIT-PROGRESS.md](00-AUDIT-PROGRESS.md), secção 5.
