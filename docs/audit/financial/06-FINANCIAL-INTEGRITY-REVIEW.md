# 06 — Precisão monetária, transações, concorrência e consistência

Referência: `origin/main` em `0f8d6547`. «Executado» significa que o resultado foi observado nesta
auditoria numa base PostgreSQL descartável; «teste» significa que existe um teste do repositório que
o afirma e que passou na execução descrita em [12](12-TEST-COVERAGE-REVIEW.md); «leitura» significa
análise estática.

## 1. Representação de dinheiro

| Ponto | Situação | Evidência |
| --- | --- | --- |
| Tipo na base de dados | `Decimal(20,6)` em todas as colunas; taxas `Decimal(24,12)` | `finance.prisma`; nenhuma coluna de vírgula flutuante nas 50 migrations |
| Tipo no backend | `decimal.js`, arredondamento `HALF_EVEN` explícito | `shared/money.ts:15` |
| Contrato da API | Montantes como texto, validados por expressão regular | `transactions.controller.ts:11-12` |
| Casas decimais | A entrada com mais casas do que a moeda admite é recusada, não arredondada (regra D8) | `shared/money-input.ts:17-34` |
| Moedas de 0, 3 e 4 casas | Tratadas | `shared/money.ts:22-49` |
| `number` em cálculo monetário no backend | Não encontrado. As ocorrências de `Number(`/`Math.*` são datas, paginação e contagens | pesquisa em `modules/finance` e `shared` |
| `number` em dinheiro nos testes | 41 ocorrências (`Number(amount…)` em asserções) | contagem por script; FIN-028 |
| Frontend | Ver [09](09-FRONTEND-REVIEW.md), secção 1 | — |

Exceções à regra D8: limite de orçamento (FIN-032) e montantes lidos de CSV, onde `1.250` com
separador decimal `.` é lido como 1,250 e mantido com três casas (FIN-013).

## 2. Cenários pedidos

| Cenário | Resultado | Como foi verificado |
| --- | --- | --- |
| Dividir 100,00 em três parcelas sem perder cêntimos | Correto: 33,33 · 33,33 · 33,34. A divisão é feita em unidades mínimas inteiras e o resto é distribuído, uma unidade de cada vez, pelas últimas parcelas | Leitura de `shared/money.ts:166-193`; testes `installment-purchase.spec.ts` e `installment-purchase-concurrency.itest.ts` (soma exata de 6 planos × 120) |
| Pagar parcialmente e liquidar depois o restante | Fatura de cartão: correto, limitado à dívida sob lock do cartão. Fatura de serviço: correto, soma afetada ≤ débito líquido. Cobrança recorrente: **não existe liquidação parcial** | Testes `concurrency.itest.ts`, `settlement-races.itest.ts`; leitura de `recurring.service.ts:798-939` |
| Estornar um pagamento parcial | Cancelar o movimento repõe a dívida e reabre a cobrança ou a fatura na mesma transação; as regularizações que dependiam desse dinheiro são revogadas | Testes `charge-settlement.itest.ts`, `settlement-races.itest.ts` |
| Aplicar descontos e juros em simultâneo | **Não aplicável**: o sistema não calcula juros nem multas. O valor financiado acima do total numa compra parcelada vai inteiro para a categoria da compra (dúvida de produto) | Leitura; [14](14-MISSING-FEATURES.md) |
| Cancelar uma operação já liquidada | Movimento com reembolsos ligados ou com estornos ativos: recusado. Movimento que liquida fatura ou cobrança: cancelado e a liquidação é desfeita. **Exceção**: pagamento de fatura criado por emparelhamento pode ser cancelado diretamente e o par fica «ativo» (FIN-019) | Testes `refunds.itest.ts`, `charge-settlement.itest.ts`; leitura de `transactions.service.ts:1241-1248` |
| Repetir uma operação após falha de comunicação | Despesa, receita, transferência, pagamento de fatura, reembolso em cartão, carregamento e compra em cartão alimentação: uma só operação **se o cliente enviar chave** (o web envia sempre). **Compra parcelada: duplica** (FIN-002) | Teste `idempotency-concurrent.itest.ts`; **executado**: duas chamadas iguais de `createInstallmentPurchase` criaram 2 planos, 24 movimentos e 2400,00 de dívida para uma compra de 1200,00 |
| Duas operações simultâneas sobre o mesmo título | Uma ganha, a outra recebe 409 ou é recusada pelo limite | Testes `concurrency.itest.ts` (sobrepagamento impossível), `charge-settlement.itest.ts` (12 rondas), `settlement-races.itest.ts`, `refunds.itest.ts` |
| Transferir entre duas contas | Débito e crédito são linhas da mesma `Transaction`, criadas num único `create` aninhado: não pode ficar a meio. Entre moedas, quatro linhas para que cada moeda feche em zero | Leitura de `ledger.service.ts:81-117`, `transactions.service.ts:565-591`; teste `transfer-rows.itest.ts` |
| Recalcular saldos após estornos | O saldo não é guardado: é sempre recalculado dos lançamentos não cancelados. Não há nada a recalcular nem a divergir | Leitura de `accounts.service.ts:61-109`; teste `ledger-safety-net.itest.ts` |

## 3. Invariantes financeiros

| Invariante | Estado |
| --- | --- |
| Σ lançamentos por transação e moeda = 0 | Imposto na aplicação, com teste de mutação a 0,000001. Não imposto na base de dados (FIN-005) |
| Saldo de conta = saldo inicial + Σ lançamentos não cancelados | Por definição |
| Total de fatura de cartão = Σ lançamentos do ciclo | Recalculado sob lock; teste de 5 rondas concorrentes |
| Σ parcelas = valor financiado | Por construção, com teste |
| Σ pagamentos ligados a uma fatura ≤ débito líquido de cada movimento | Sob lock; `CHECK amount > 0`; único `(billId, transactionId)` |
| Σ reembolsos ligados ≤ crédito e ≤ elegível de cada despesa | Sob lock de todos os movimentos por ordem de id; índice único parcial |
| Um extrato importado duas vezes não cria movimentos novos | Verdade enquanto o movimento original estiver ativo. **Falso depois de uma correção do montante** (FIN-001, executado) |
| Uma transação contabilizada não muda de valor, moeda, conta nem data | Nenhum código o faz; a base de dados não o impede (FIN-005) |

Não foi executada, sobre a base de testes, uma consulta independente de «Σ por transação e moeda»
no fim das suites de concorrência; o padrão de engenharia (§3.3) pede-a e ela só existe em
`scripts/test-upgrade.mjs` (FIN-028).

## 4. Atomicidade

Todas as escritas financeiras revistas correm dentro de `prisma.$transaction`, com o evento de
auditoria na mesma transação. Um erro reverte tudo. Casos particulares:

- **Compra parcelada**: plano, parcelas e até 120 movimentos numa só transação; o teste
  `installment-purchase-recalc.itest.ts` confirma o rollback total quando o tempo limite é excedido.
- **Correção**: cancelamento e relançamento na mesma transação, com `correlationId` comum.
- **Confirmação de importação**: atómica **por linha**, por decisão (ADR-0029). Uma falha a meio
  deixa as linhas já lançadas; repetir é seguro porque as já importadas são saltadas.
- **Emparelhamento de transferência**: cancela os dois originais e cria a transferência na mesma
  transação, transportando as linhas importadas.

## 5. Idempotência

Não é um mecanismo de plataforma. É um campo `idempotencyKey` no corpo de alguns DTO, guardado em
`transactions.idempotencyKey` (único) com prefixo de household e de tipo de operação.

| Rota de escrita de dinheiro | Chave | Observação |
| --- | --- | --- |
| `POST transactions/expense`, `income`, `transfer` | opcional | O web envia sempre |
| `POST transactions/card-payment` | opcional; obrigatória com `allowExcess` | Dois pagamentos parciais iguais sem chave passam ambos |
| `POST transactions/card-refund` | obrigatória | — |
| `POST transactions/installment-purchase` | **não existe** | FIN-002 |
| `POST benefit-cards/:id/top-ups`, `purchases` | opcional | O web envia sempre |
| `POST transactions/:id/correct` | não existe | A repetição é recusada com 400 (original já cancelado): não duplica, mas não devolve o resultado |
| `POST imports/:id/confirm` | proteção natural | Reclamação condicional do lote e de cada linha |
| `POST bills/:id/payments`, `refunds/links`, `recurring/charges/:id/match` | proteção natural | Índice único ou `updateMany` condicional |
| `POST bills` | **nenhuma** | Fatura duplicada não é detetada (FIN-004) |

Com a mesma chave e corpo diferente a resposta é 409, mas a comparação cobre só tipo, data, linhas
de conta, categoria e valor original: descrição, notas, etiquetas e comerciante não entram (FIN-009).

## 6. Concorrência

Mecanismos: locks de linha com `householdId`, `FOR SHARE` nas contas, lock consultivo por cartão,
ordem de locks por id, escritas condicionais. As suites de concorrência do repositório passam
(1154 testes de integração, ver [12](12-TEST-COVERAGE-REVIEW.md)).

Fragilidades encontradas por leitura, não reproduzidas:

- FIN-017: `recategorize` lê o estado antes do lock e não o relê; um cancelamento concorrente deixa
  recategorizar um movimento cancelado. Sem efeito em saldos.
- FIN-015: duas confirmações do mesmo lote podem deixá-lo `FAILED` apesar de confirmado. Nenhum
  movimento é duplicado.
- FIN-022: duas criações simultâneas da mesma categoria-raiz ficam ambas.

## 7. Consistência entre origens

O risco de integridade mais relevante deste módulo não está no livro, está nas **fronteiras entre
origens do mesmo facto**:

- extrato importado ↔ movimento corrigido (FIN-001, executado);
- extrato importado ↔ extrato com identificadores bancários diferentes (FIN-006);
- extrato importado ↔ documento fiscal aprovado (FIN-007);
- cobrança recorrente de valor fixo com identificador constante (FIN-014).

Em todos, o livro fica internamente coerente (soma zero, saldo = Σ lançamentos) mas regista duas
vezes, ou deixa de registar, o mesmo facto do mundo real.

## 8. Evidência de execução

Reproduções feitas com os serviços reais contra PostgreSQL, com dados sintéticos, num ficheiro de
teste temporário que não faz parte deste PR:

| Issue | Passos | Resultado observado |
| --- | --- | --- |
| FIN-002 | Duas chamadas iguais a `createInstallmentPurchase` (1200,00 em 12×) | `installmentPlan.count = 2`, 24 movimentos ativos, `currentDebt = "2400.000000"` |
| FIN-001 | Importar «Mercado −10,00»; reimportar (controlo: `EXACT`); corrigir o montante para 12,00; reimportar e confirmar | Veredicto `NEW`; `{"imported":1,"skipped":0}`; duas despesas ativas na conta: −12 e −10 |
| FIN-001 (limite) | O mesmo, corrigindo só a descrição | Veredicto `PROBABLE` (o sinal fraco de ±3 dias protege este caso) |
| FIN-003 | Cartão alimentação; `openingBalance` alterado para −10,00; compra de 3,00; `overview` | `Error: Valor inválido: -10,00 não pode ser negativo` |
