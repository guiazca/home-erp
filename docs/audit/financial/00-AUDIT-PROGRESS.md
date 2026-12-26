# 00 — Progresso e método da auditoria

Auditoria técnica independente do módulo financeiro do Home ERP.

| | |
| --- | --- |
| Commit auditado | `origin/main` em `0f8d6547bc31705a53afafd9d120b4c65e566a1a` |
| Data | 26/12/2026 |
| Onde | worktree própria, branch `docs/audit-financial`; a árvore principal não foi tocada |
| Estado | **concluída** |
| Entregável | 19 documentos em `docs/audit/financial/`, num PR sem merge |

## 1. Fases

| Fase | Estado | Resultado |
| --- | --- | --- |
| 1. Reconhecimento e inventário | concluída | [02](02-MODULE-INVENTORY.md) |
| 2. Execução das verificações (tipos, lint, testes, build, migrations) | concluída | [12](12-TEST-COVERAGE-REVIEW.md), secção 1 |
| 3. Revisão por grupos | concluída | cinco grupos, dois de cada vez |
| 4. Confirmação dos achados e reproduções | concluída | [06](06-FINANCIAL-INTEGRITY-REVIEW.md), secção 8 |
| 5. Consolidação do catálogo de issues | concluída | [15](15-ISSUES-BACKLOG.md), 60 issues |
| 6. Documentos por área | concluída | 03 a 14 |
| 7. Planos e relatório final | concluída | [16](16-REMEDIATION-PLAN.md), [17](17-TEST-PLAN.md), [18](18-FINAL-REPORT.md), [01](01-EXECUTIVE-SUMMARY.md) |
| 8. Revisão final | concluída | secção 6 deste documento |

## 2. Método

A revisão foi repartida em cinco grupos, cada um com um revisor que só leu código (não executou
nada) e devolveu ficheiros lidos, fluxos, achados com tentativa de refutação, pontos positivos,
avaliação dos testes e limitações:

| Grupo | Âmbito |
| --- | --- |
| 1 | núcleo contabilístico: livro, movimentos, contas, categorias, orçamentos, câmbios, reembolsos, transferências |
| 2 | cartões, faturas de serviço, contratos, recorrências, calendário, investimentos |
| 3 | importações, inbox, documentos, relatórios, dashboard, exportações |
| 4 | schema, migrations, autenticação, autorização, idempotência, auditoria, erros, trabalhos, MCP |
| 5 | frontend financeiro e contratos entre frontend e backend |

A consolidação fundiu achados repetidos (por exemplo, a compra a prestações sem idempotência foi
encontrada por quatro grupos), reconfirmou no código os achados P1 e P2, reviu severidades e
reproduziu por execução os mais graves. Um achado foi rebaixado depois de lida a documentação de
operação (migrations no arranque, hoje FIN-033).

## 3. O que foi executado

Tudo localmente, com dados sintéticos, numa base PostgreSQL descartável em `127.0.0.1` criada para
esta auditoria e removida no fim. Nenhum ambiente real foi tocado.

| Verificação | Resultado |
| --- | --- |
| `pnpm install --frozen-lockfile`, `pnpm db:generate` | ok |
| `pnpm typecheck` | passa |
| `pnpm lint` (raiz) | **falha**, 10 erros de parsing (FIN-045) |
| `pnpm -r lint` | passa |
| API unitários | 2258 passam, 1 `todo` |
| Web unitários | 1430 passam |
| Servidor MCP | 70 passam |
| `pnpm build` | passa |
| `prisma migrate deploy` em base vazia | 50 migrations, sem erro |
| `prisma migrate diff --exit-code` | sem diferenças |
| API integração | 1154 passam |
| Reproduções | FIN-001, FIN-002, FIN-003 (PostgreSQL); FIN-046 (jsdom) |
| E2E | **não executados** |

As reproduções usaram ficheiros de teste temporários, retirados da worktree depois de correrem; não
fazem parte do PR.

## 4. O que não foi feito, e porquê

| Não feito | Motivo |
| --- | --- |
| Alterar código, schema, dependências ou dados | fora do mandato desta fase |
| Criar issues externas | fora do mandato |
| Verificação num browser | não realizada; os achados de ecrã assentam em leitura e num teste de componente |
| Testes E2E | precisam de repor a base de desenvolvimento, o que neste projeto não é feito por agentes |
| Medição de desempenho | não realizada |
| Teste de atualização com dados | não realizado |
| Ler auditorias anteriores e `docs/reports/` | de propósito, para manter a independência |

Uma execução do `pnpm install` alterou o `pnpm-lock.yaml` da worktree (acrescentou o importador
`apps/instagram-downloader`). A alteração foi revertida e ficou registada como parte de FIN-045.

## 5. Limitações

- **Não lidos**: `platform/backup`, `maintenance`, `system`, `health`, `instance` (exceto a
  verificação de administrador), a maior parte de `platform/oauth`, `platform/auth` além do guard,
  dos papéis e das credenciais de API, os middlewares `nul-byte` e `json-depth`,
  `people/profile.service.ts`, e `server.ts`, `config.ts` e `projections.ts` do servidor MCP.
- **`init/migration.sql`** foi analisado por extração (tipos, índices, chaves), não linha a linha. A
  coerência entre schema e migrations foi confirmada por `prisma migrate diff`.
- **`seed.ts`** foi lido até à linha 136.
- **Testes**: cerca de quinze suites de integração e alguns unitários foram lidos na íntegra; os
  restantes foram avaliados por títulos, excertos e pesquisa de padrões. As contagens de
  [12](12-TEST-COVERAGE-REVIEW.md), secção 3, vêm de expressões regulares.
- **Tipos de resposta do web**: só a lista de movimentos, a pré-visualização de importação e dois
  campos de benefícios foram comparados com o backend.
- **Tabela de invalidação de cache** ([09](09-FRONTEND-REVIEW.md), secção 5): as chaves em falta
  baseiam-se no que cada consulta lê; só as marcadas a negrito foram confirmadas.
- **Alguns números de linha** de issues P4 vêm das notas de leitura e não foram reconfirmados um a
  um.
- **Leituras por id sem filtro de household**: procuradas por script, com revisão manual das escritas
  e revisão por amostra das leituras. Nenhuma explorável foi encontrada; uma escondida atrás de um
  helper pode ter escapado.
- **Proteção natural contra duplicados** não verificada para `POST /finance/accounts`,
  `POST /finance/cards`, `POST /finance/bills/:id/adjustments` e `POST /finance/exchange-rates`.
- **Acessibilidade** não auditada.
- **ADR**: nem todos foram lidos; algumas dúvidas de [14](14-MISSING-FEATURES.md) podem já ter
  resposta num ADR.

## 6. Revisão final

| Verificação | Resultado |
| --- | --- |
| Os 19 documentos existem | sim |
| Todas as issues têm identificador único, de FIN-001 a FIN-060 | sim |
| As severidades são as mesmas em todos os documentos | sim (verificado por script para P1 e P2) |
| Todas as issues têm etapa no plano de remediação | sim (verificado por script) |
| Todas as issues P1 e P2 têm teste no plano de testes | sim |
| Cada issue indica a classe de evidência | sim |
| Nada é dado como confirmado por execução sem o ter sido | só FIN-001, 002, 003, 045 e 046 |
| As limitações estão escritas | secção 5 e [18](18-FINAL-REPORT.md), secção 7 |
| Há um só veredito | sim: reprovado para produção neste commit |
| Não há segredos, credenciais nem dados pessoais nos documentos | sim |
| Só foram criados documentos; a árvore de trabalho só tem `docs/audit/` | sim |
| A base descartável foi removida | sim |
