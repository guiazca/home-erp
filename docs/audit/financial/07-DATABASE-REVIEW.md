# 07 — Revisão da base de dados e persistência

Referência: `origin/main` em `0f8d6547`. PostgreSQL 17, Prisma 6. Schema em `apps/api/prisma/`
(`finance.prisma`, 1520 linhas; `core.prisma`, 469) e 50 migrations.

## 1. Verificado por execução

Numa base PostgreSQL descartável criada para esta auditoria:

| Verificação | Comando | Resultado |
| --- | --- | --- |
| Todas as migrations aplicam-se a uma base vazia | `prisma migrate deploy` | 50 aplicadas, sem erro |
| As migrations produzem exatamente o schema | `prisma migrate diff --from-url … --to-schema-datamodel prisma --exit-code` | «No difference detected» |

Não foi executado nenhum teste de atualização a partir de uma versão anterior com dados.

## 2. Tipos monetários

- Todas as colunas de dinheiro são `Decimal(20,6)`; taxas e preços unitários `Decimal(24,12)`;
  percentagens `Decimal(6,2)` e `Decimal(10,4)`. Pesquisa por `DOUBLE|REAL|FLOAT|MONEY` nas 50
  migrations: zero ocorrências.
- A escala de 6 casas é superior ao expoente de qualquer moeda suportada. A regra D8
  (`shared/money-input.ts`) recusa, na entrada, casas a mais do que a moeda admite, em vez de
  arredondar. Exceção: limite de orçamento (FIN-032) e montantes importados de CSV (FIN-013).

## 3. O que a base de dados garante e o que depende só da aplicação

**Garantido por CHECK ou índice único** (`20260808161500_financial_invariants` e posteriores):
lançamento com exatamente conta ou categoria; `amount <> 0`; moeda em maiúsculas em `postings` e
`financial_accounts`; taxa positiva; dias de fecho e vencimento 1–31; períodos ordenados;
`installmentCount >= 1`; `bill_payments.amount > 0`; `bill_adjustments.amount > 0`; ligações de
reembolso positivas, entre transações distintas e com um só vínculo ativo por par (índice único
parcial); uma versão de preço de contrato por data; valor e moeda em par nos eventos de calendário.
Unicidades relevantes: `transactions.idempotencyKey`, `installmentId`, `expectedChargeId`,
`importedRecordId`; `card_statements(cardId, closingDate)`; `installments(planId, sequence)`;
`expected_charges(ruleId, dueDate)`; `bill_payments(billId, transactionId)`;
`budgets(householdId, periodStart)`; `budget_lines(budgetId, categoryId, currency)`;
`imported_record_links.importedRecordId`; `document_inbox_items(householdId, contentHash)`.

**Depende só do código** (nenhum `TRIGGER` nem `FUNCTION` em nenhuma migration):

| Invariante | Onde é imposto | Issue |
| --- | --- | --- |
| Soma zero dos lançamentos por transação e moeda | `ledger.service.ts:227-258` | FIN-005 |
| Moeda do lançamento igual à moeda da conta | `ledger.service.ts` e chamadores | FIN-005 |
| Conta e categoria do mesmo household da transação | `ledger.service.ts:337-358` | FIN-005 |
| Imutabilidade de transações e lançamentos contabilizados | Convenção: nenhum código faz `update` de valor nem `delete` | FIN-005 |
| Imutabilidade de `audit_events` e `transaction_revisions` | Convenção | FIN-021 |
| Sinal dos montantes em parcelas, planos, faturas, linhas, orçamentos, extratos e limites | Validação de cada serviço | FIN-025 |
| Nome único de categoria-raiz | Leitura antes da escrita, sem lock | FIN-022 |
| Fatura de serviço não duplicada | Nada | FIN-004 |

A escala também não é limitada na aplicação: `assertBalanced` soma com `decimal.js` sem recusar
linhas com mais de 6 casas, pelo que três linhas com 7 casas podem somar zero em memória e ficar
desequilibradas em 0,000001 depois do arredondamento do `numeric(20,6)`. Hoje não é alcançável
(os montantes da API têm no máximo 6 casas), mas é a condição que um futuro rateio violaria (FIN-005).

## 4. Chaves estrangeiras, cascatas e eliminação

- `postings.accountId` e `postings.categoryId` são `RESTRICT`: não se apaga conta nem categoria com
  movimentos.
- A única cascata que apagaria movimentos contabilizados é `households → transactions → postings`.
  A aplicação nunca apaga `household`, `transaction` nem `posting` (só o `seed.ts`).
- O cancelamento é `status = CANCELLED`, com revisão que guarda o estado anterior completo.
- Eliminações físicas no financeiro: `bill_payments` (desligar um débito), `budget_lines`,
  `calendar_events` e respetivas exceções, `categorization_rules`, e `expected_charges` ainda
  `EXPECTED`. Todas com evento de auditoria na mesma transação, exceto as cobranças previstas.
- Tabelas sem `householdId` próprio (herdam do pai): `postings`, `transaction_revisions`,
  `card_statements`, `installments`, `expected_charges`, `bill_lines`, `imported_records`,
  `budget_lines`, `attachments`. As consultas chegam-lhes sempre por um pai validado.
- `finance.exchange_rates` é global (sem `householdId`): escrita por `upsert` nas transferências
  cambiais e nunca lida (FIN-020).
- `categorization_rules.householdId` não tem chave estrangeira; `core.outbox_events` não tem
  nenhum código que a use (FIN-030).

## 5. Índices

As consultas principais por `householdId` + data estão cobertas (`transactions(householdId, date desc)`,
`bills(householdId, periodEnd desc)`, `audit_events(householdId, occurredAt desc)`,
`import_batches(householdId, createdAt desc)`). Faltam índices em chaves estrangeiras usadas em
junções e em `SET NULL` (`transactions.billId`, `merchantId`, `responsiblePersonId`;
`bills.contractId`; `installments.cardStatementId`; `recurring_rules.contractId`;
`discrepancies.billId`; `review_items(subjectType, subjectId)`), e `review_items.dedupeKey` não tem
unicidade. Sem medição, é risco e não defeito (FIN-029).

## 6. Migrations

- Destrutiva: `20261225220000_drop_unused_import_columns` (remove três colunas que, segundo o
  comentário e a pesquisa no código, nunca foram escritas). As restantes são aditivas ou trocam
  índices sem perda.
- Reescrevem dados financeiros existentes: `20261126250000_card_credit_carry` (recalcula crédito e
  estado dos extratos em PL/pgSQL, que tem de coincidir com `carryCredit()` da API);
  `20261126200000_bill_payments` (cria pagamentos a partir de `transactions.billId`);
  `20261126290000_imported_record_links` (reconstrói ligações lendo texto em português dentro de
  `notes`). Só afetam bases que ainda não as aplicaram (FIN-033).
- Aplicação no arranque do contentor (`deploy/api-entrypoint.sh`), depois de um `preflight`. O
  procedimento documentado exige backup antes da atualização; o invariante I13 diz que as migrations
  «correm por job explícito, não por cada réplica ao arrancar» (FIN-033).

## 7. Concorrência ao nível da persistência

Padrões observados e consistentes: `SELECT … FOR UPDATE` com `householdId` antes de escrever por id;
`FOR SHARE` nas contas em cada movimento contra `FOR NO KEY UPDATE` no arquivo; lock consultivo por
cartão; locks por ordem de id quando são vários movimentos; `INSERT … ON CONFLICT DO NOTHING` em
faturas de cartão e orçamentos; `updateMany` condicional para transições de estado. Os testes de
integração de concorrência passam (ver [12](12-TEST-COVERAGE-REVIEW.md)). Exceções registadas:
FIN-017 (verificações lidas antes do lock) e FIN-015 (corrida no estado do lote de importação).

## 8. Consultas e volume

- Saldos: três `groupBy` sobre todos os lançamentos das contas em cada listagem de contas.
- Relatórios mensal/anual e exportações: carregam os movimentos do período e agregam em memória
  (exportação até 5 anos).
- Calendário e «comprometido»: `loadSchedules` lê todas as faturas de contrato e cobranças, sem
  limite inferior de data, em cada leitura.
- Visão geral dos cartões alimentação: duas consultas a todos os lançamentos de carregamentos.

Tudo cresce linearmente com o histórico. Não há medições: é risco identificado por análise
estática (FIN-029). Não foram encontrados padrões N+1 em listagens, com exceção de duas consultas
por candidato no emparelhamento de transferências.

## 9. Paginação

Listas com cursor estável e validado como pertencente ao household (`transactions`, `budgets`,
`exchange-rates`, `bills`, cobranças, inbox, importações). `transactions.service.ts` reimplementa
o limite de página em vez de usar o utilitário partilhado (FIN-030).
