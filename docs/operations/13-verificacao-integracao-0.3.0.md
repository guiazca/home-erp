# Verificação da integração sequencial #9 → #13 (0.3.0)

**Data:** 22 de novembro de 2026. **Estado:** verificado na branch do PR #13 já com a `main` (que inclui o #9, commit `26efd9c`) integrada. Verificado duas vezes: primeiro numa simulação local, depois na branch final.

Ambiente: PostgreSQL 17 em Docker local, bases descartáveis criadas para esta verificação (`homeerp_migr`, `homeerp_check`, `homeerp_it`). A base de desenvolvimento `homeerp` não foi tocada. Dados exclusivamente fictícios.

## Conflitos entre os PRs

Na integração real da `main` na branch do #13 apareceram exatamente os conflitos previstos. Só documentação: `CHANGELOG.md` e `docs/operations/01-current-state.md`. A harness de integração (`vitest.integration.config.ts`, `test/integration/helpers.ts`, script `test:integration`, ignore no ESLint) é idêntica nos dois PRs e fundiu sem conflito; `apps/web/src/lib/api.ts` fundiu automaticamente. Resolução: manter as duas entregas no CHANGELOG (secções separadas) e as duas linhas no `current-state`, removendo a linha antiga de «Orçamentos».

## Migration sobre dados históricos

Esquema da `main` (commit `26efd9c`, sem a migration nova) aplicado numa base vazia; dados criados pelo código consolidado (smokes: 52 transações, 108 postings, 11 faturas, 13 parcelas, 19 contas, 2 cartões, 40+ eventos de auditoria, 36 registos importados) mais um orçamento legado inserido por SQL. Checksum (md5 por tabela) de 11 tabelas **antes e depois** da migration `20261122120000_budget_lines_per_currency`: **idênticos**. O índice `(budgetId, categoryId)` foi substituído por `(budgetId, categoryId, currency)` e o orçamento legado continua legível pela API nova. (Uma primeira tentativa foi descartada por ter snapshots vazios; refeita com verificação de conteúdo.)

## Resultados na versão consolidada

| Verificação                                                                                        | Resultado                                         |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `pnpm check:full` (secret scan, lint, typecheck, testes, build, smokes)                            | exit 0                                            |
| Testes unitários API / backup-agent                                                                | 356 / 88 passam                                   |
| Testes de integração PostgreSQL (3 execuções, base recriada de raiz)                               | 32/32, 32/32, 32/32                               |
| Smokes 0.1.0/0.2.0 (fluxo, análise, importação, Brasil, multimoeda, categorização, emparelhamento) | 29, 27, 21, 14, 49, 23, 24 verificações, 0 falhas |
| Smoke contas e cartões (dois households)                                                           | 39/39                                             |
| Auditoria funcional                                                                                | 172/172                                           |
| Migrations numa base vazia                                                                         | aplicam; `migrate status` em dia                  |

Acrescentado após a verificação: teste de integração «gasto numa conta/cartão arquivado continua a contar no orçamento» (32/32) e inclusão do smoke de contas e cartões em `pnpm smoke`.

## Problemas encontrados na verificação

- Uma execução de `check:full` falhou no lint por uma cópia de `dist` que eu coloquei dentro de `apps/` para servir a API: artefacto do ensaio, não do projeto. Repetida com a cópia fora do repositório.
- Nenhum defeito do código dos PRs.

## Não executado

Testes automáticos do frontend (não existem; dívida registada). Instalação em Debian/OnPromise. Qualquer teste com dados reais.
