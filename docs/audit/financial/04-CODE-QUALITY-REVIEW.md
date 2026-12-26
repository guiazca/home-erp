# 04 — Revisão da qualidade do código

Referência: `origin/main` em `0f8d6547`. Identificadores `FIN-nnn` em
[15-ISSUES-BACKLOG.md](15-ISSUES-BACKLOG.md).

## 1. Verificações automáticas (executadas)

| Verificação | Comando | Resultado |
| --- | --- | --- |
| Tipos | `pnpm typecheck` | passa |
| Lint por pacote (o que a CI usa) | `pnpm -r lint` | passa |
| Lint na raiz (usado por `check:quick` e por `release.yml:90`) | `pnpm lint` | **falha**: 10 erros de parsing e 3 avisos (FIN-045) |
| Build | `pnpm build` | passa |

Os 10 erros de `pnpm lint` são ficheiros que o serviço de projeto do TypeScript não encontra
(`apps/instagram-downloader/src/*` e `apps/api/prisma/seed-safety.ts`). Não são do módulo financeiro,
mas impedem o comando de verificação rápida e o passo de lint do workflow de release.

## 2. O que está bem

- **Sem atalhos de tipo.** Nos ficheiros de produção do núcleo contabilístico não há `any`,
  `@ts-ignore`, `eslint-disable`, `TODO` nem `FIXME` (pesquisa).
- **Funções puras separadas do acesso a dados.** Os cálculos vivem em ficheiros sem Prisma
  (`shared/money.ts`, `shared/dates.ts`, `cards/statement-math.ts`, `imports/duplicate-rule.ts`,
  `refunds/refund-amounts.ts`, `calendar/events.ts`, `exchange-rates/rate-policy.ts`) e têm testes sem
  mocks.
- **Comentários que explicam o porquê.** As ordens de lock, as decisões de produto e as limitações
  estão escritas junto do código (por exemplo `imports/imports.service.ts:710-727`,
  `ledger/ledger.service.ts:19-23`).
- **Nomes e idioma consistentes.** Código em inglês, documentação em português, como o `AGENTS.md`
  exige. Exceções em FIN-041 e FIN-055.
- **Erros com código estável.** As recusas de negócio devolvem um `code` que o cliente pode tratar
  (`TRANSACTION_PAYMENT_EXCEEDS_OUTSTANDING`, `RECURRING_CHARGE_ALREADY_SETTLED`, …).

## 3. Problemas

| Tema | Onde | Issue |
| --- | --- | --- |
| Ficheiro com dez responsabilidades | `transactions/transactions.service.ts` (1751 linhas) | FIN-031 |
| Serviço dentro do ficheiro do controller | `categories/categories.controller.ts`, `inbox/inbox.controller.ts`, `dashboard/dashboard.controller.ts` | FIN-031 |
| Código sem chamadores | `LedgerService.accountBalance`, funções em `shared/money.ts` e `shared/dates.ts` | FIN-030 |
| Estados e tipos que ninguém escreve, filtrados de formas diferentes | `PLANNED`, `PENDING`, `RECONCILED`, `ADJUSTMENT`, `OPENING_BALANCE`, `CLOSED` | FIN-030 |
| Mecanismo reimplementado | idempotência em três serviços; paginação em `transactions.service.ts` | FIN-009, FIN-030 |
| Comentário que contradiz o código | prestações (`transactions.service.ts:853-859`); documentos (`document-inbox.service.ts:124-127`) | FIN-027, FIN-037 |
| Campos mortos no modelo | `Installment.status = 'PAID'`, `InstallmentPlan.isCancelled`, `bills.isPaid`, `postings.baseAmount` | FIN-027, FIN-020 |
| Assinaturas que confiam no chamador | métodos de `CardsService` sem `householdId` | FIN-030 |
| Texto fixo em português no backend | `calendar.service.ts:175,179`; `document-inbox.service.ts:169` | FIN-041 |
| Componentes muito grandes no web | `ContractsPage.tsx` (1061), `BenefitCardsPage.tsx` (1011), `ImportPage.tsx` (884) | FIN-060 |
| Duplicação no web | três invólucros de formulário, cinco `useRefresh`, listas de chaves de cache por ecrã | FIN-049, FIN-060 |
| Tipos da API copiados à mão | `apps/web/src/lib/api.ts` | FIN-058 |
| `Number()` sobre montantes em testes | 41 ocorrências | FIN-028 |

## 4. Complexidade

O risco de manutenção concentra-se em três sítios: `transactions.service.ts`,
`imports/imports.service.ts` (confirmação de lote, linhas 560-907) e
`contracts/contract-audit.service.ts`. Nos três, a lógica está correta no que foi lido, mas uma
alteração exige ter presentes muitas regras ao mesmo tempo. A separação recomendada em FIN-031 é por
caso de uso (pagamento de fatura, compra parcelada, leituras), não por camada.

## 5. Apreciação

O código é legível, tipado com rigor e consistente. Os problemas de qualidade são de acumulação
(ficheiros que cresceram, estruturas previstas e nunca usadas) e não de descuido. Nenhum deles causa
por si um erro financeiro; dois deles (comentário contraditório nas prestações e estados filtrados de
formas diferentes) podem induzir um erro numa alteração futura.

**Nota: 7,5 em 10.**
