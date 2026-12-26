# 10 — Revisão do backend

Referência: `origin/main` em `0f8d6547`. Caminhos relativos a `apps/api/`. Identificadores `FIN-nnn`
em [15-ISSUES-BACKLOG.md](15-ISSUES-BACKLOG.md). Arquitetura em [03](03-ARCHITECTURE-REVIEW.md),
integridade em [06](06-FINANCIAL-INTEGRITY-REVIEW.md), segurança em [08](08-SECURITY-REVIEW.md).

## 1. Contratos da API

- **Validação de entrada.** `ValidationPipe` global com `whitelist` e `forbidNonWhitelisted`; DTO com
  `class-validator`. Montantes como texto, validados por expressão regular e pela regra de casas da
  moeda (`shared/money-input.ts:17-34`). Datas civis validadas a sério: 30 de fevereiro e horas com
  offset são recusadas (`shared/validation.ts:17-26`).
- **Erros.** Formato `problem+json` com `code` estável (`platform/http/problem-details.filter.ts`).
  Estouro numérico dá 400 com reversão; tempo limite de transação dá 503 sem sugerir repetição cega
  (`:140-152,217-229`). Em produção não saem stack traces; fora de produção sai `exception.message`,
  e `NODE_ENV` não é validado (FIN-026).
- **Respostas.** A maior parte passa por funções de apresentação. Contas, categorias e o resultado de
  cancelar ou corrigir devolvem a linha do Prisma tal como está, incluindo IBAN e número de conta
  (FIN-023), o que contraria a regra do `AGENTS.md` sobre modelos Prisma como contrato público.
- **Paginação.** Por cursor, com ordem total e cursor confirmado como pertencente ao household
  (`transactions.service.ts:1107-1113`).
- **OpenAPI.** `/api/docs` só fora de produção. O web não gera tipos a partir dele (FIN-058).
- **Idempotência.** Campo opcional em alguns DTO, ausente na compra a prestações (FIN-002, FIN-009).

## 2. Regras por rota de escrita

| Área | Escrita | Transação e lock | Idempotência | Auditoria | Observações |
| --- | --- | --- | --- | --- | --- |
| Despesa, receita | `POST /finance/transactions/expense`, `/income` | uma transação; `FOR SHARE` nas contas | opcional | sim | — |
| Transferência | `POST …/transfer` | uma transação | opcional | sim | FIN-020 |
| Pagamento de fatura | `POST …/card-payment` | lock do cartão; `FOR NO KEY UPDATE` na conta | opcional; obrigatória com excesso | sim | FIN-009 |
| Reembolso em cartão | `POST …/card-refund` | lock da compra antes da fatura | **obrigatória** | sim | — |
| Compra a prestações | `POST …/installment-purchase` | uma transação; lock do cartão | **não existe** | sim | FIN-002 |
| Cancelar | `DELETE …/:id` | `FOR UPDATE` | natural (segundo pedido recusado) | revisão e evento | FIN-019 |
| Corrigir | `POST …/:id/correct` | `FOR UPDATE`; cancela e relança | natural | dois eventos ligados | FIN-001 |
| Recategorizar | `PATCH …/:id/category` | `FOR UPDATE` | natural | revisão e evento | FIN-017 |
| Emparelhar, desemparelhar | `POST /finance/transfers/pair`, `/:id/unpair` | lock por ordem de id | natural | sim | FIN-017, FIN-018 |
| Reembolsos | `POST /finance/refunds/links` | lock de todos os movimentos | índice único parcial | sim | — |
| Contas | `POST`, `PATCH`, arquivar | `FOR NO KEY UPDATE`; escrita condicional | — | sem valores | FIN-021, FIN-024 |
| Categorias | `POST`, `PATCH` | lock só na edição | — | sem valores | FIN-022 |
| Orçamentos | `PUT`, `DELETE limits` | `ON CONFLICT` e `FOR UPDATE` | natural | antes e depois | FIN-032 |
| Cartões | `POST`, `PATCH`, arquivar | escrita condicional | — | sim | — |
| Cartões alimentação | carregamento, compra, estorno | lock da compra no estorno | opcional | sim | FIN-003, FIN-009 |
| Faturas de serviço | `POST /finance/bills` | `FOR SHARE` no contrato | **nenhuma**; sem deteção de duplicado | sim | FIN-004 |
| Pagamento de fatura de serviço | `POST /finance/bills/:id/payments` | lock do movimento; CHECK e índice único | natural | sim | — |
| Contratos, preços | `POST`, `PATCH` | `FOR UPDATE`; versões só de acréscimo | — | antes e depois | FIN-044 |
| Recorrências | `POST`, `PATCH`, liquidar, descartar | lock da regra; escrita condicional | natural | sim | FIN-040 |
| Calendário | eventos manuais | — | índice único por household e chave | sim | — |
| Importação | carregar, confirmar | transação por linha; lock por conta | regra de duplicados | por linha | FIN-001, 006, 014, 015 |
| Documentos | aprovar, rejeitar | escrita condicional e despesa na mesma transação | hash do conteúdo | sim | FIN-007 |
| Inbox | responder, resolver, adiar | escrita condicional | natural | sim, exceto fecho automático | FIN-037 |
| Câmbios | `POST /finance/exchange-rates` | transação; só acrescenta | — | sim | — |

## 3. Datas e fusos

Datas de movimentos são civis (`@db.Date`), sem hora; «hoje» é calculado no fuso do household
(`shared/household-today.ts`). A atribuição de uma compra à fatura usa só a data civil e trata os
dias 29 a 31 pelo último dia do mês (`shared/dates.ts:109-140`). A aritmética de meses preserva o dia
nominal (`dates.ts:48-60`). Não foi encontrado defeito de datas no backend.

## 4. Tratamento de erros e observabilidade

- Logs sem corpos de pedido, tokens ou valores; erros do Prisma reduzidos a classe e código
  (`platform/prisma/loggable-error.ts:15-24`); query string fora dos logs.
- Existe um id de correlação por pedido (`platform/http/correlation.middleware.ts:16-20`), mas não é
  gravado nos eventos de auditoria (FIN-021), pelo que não se consegue ligar um evento ao pedido que
  o originou.
- Uma falha num trabalho em segundo plano fica registada no estado do lote (importação) ou no log.
  Não há métricas nem alertas; para uma instalação doméstica é proporcional.
- `GET /finance/benefit-cards` devolve 500 com um saldo inicial negativo (FIN-003): é o único erro
  não tratado confirmado.

## 5. Integrações

- **MCP.** Sem acesso à base de dados, só HTTP para loopback, credencial só de leitura. Três
  ferramentas (calendário, recorrências, investimentos) chamam rotas sem `@ApiReadOnlyAllowed()` e
  recebem 403 (FIN-008).
- **CLI.** Nenhum comando lê, altera ou exporta dados financeiros.
- **Serviços externos.** Nenhum no módulo financeiro. As taxas de câmbio são introduzidas à mão.

## 6. Apreciação

Backend sólido: validação estrita, erros tipados, locks com ordem escrita, um só caminho de escrita
no livro. As fraquezas são a idempotência por DTO em vez de por plataforma, a auditoria sem valores
fora dos movimentos, e alguns objetos sem ciclo de vida completo.

**Nota: 8 em 10.**
