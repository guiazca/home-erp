# Reembolsos — desenho e testes (antes da implementação)

**Estado:** desenho e plano de testes. **Não há implementação.** Nada aqui altera
o código, as migrations ou os registos existentes. Pedido pelo proprietário a
22 de novembro de 2026; a implementação é um incremento do Gate 3 (financeiro) e
exige a aprovação das questões da secção 8.

## 1. Decisão funcional (do proprietário)

1. Um reembolso **identificado e ligado a uma despesa** reduz a **despesa líquida**
   dessa despesa, para efeitos analíticos.
2. Preservam-se o **valor bruto**, o **reembolso**, a **origem** e a **trilha de
   auditoria**.
3. Um reembolso **não é receita operacional**.
4. Um crédito **não identificado** não é tratado automaticamente como reembolso.
5. **Não** se quebram importações antigas nem se modificam registos históricos em silêncio.

## 2. Estado atual (verificado no código)

| Facto | Onde |
| --- | --- |
| Uma entrada importada vira `INCOME`; uma saída vira `EXPENSE`. A importação aceita **qualquer** categoria, inclusive de despesa numa entrada | `imports.service.ts` (confirm) |
| Relatórios mensais/anuais contam só `kind IN (EXPENSE, INCOME)` | `reports.service.ts` |
| O gasto de orçamentos soma só `kind = EXPENSE`, estado ≠ cancelada/planeada, por categoria e moeda | `budgets.service.ts` |
| Faturas de cartão: total = simétrico da soma das postings na conta do cartão, exceto `CARD_PAYMENT` | `cards.service.ts` (`recalculateStatement`) |
| Não existe a noção de reembolso nem ligação entre uma despesa e um crédito | — |
| Consequência hoje | Um estorno importado como `INCOME` infla a **receita** e não reduz a despesa; classificado numa categoria de despesa, fica fora dos orçamentos |

## 3. Princípios do desenho

- **Aditivo e reversível.** Nenhum registo existente muda. A ligação é um facto novo, com auditoria; desligar é outro facto novo.
- **Dupla contagem impossível.** Um crédito ligado deixa de contar como receita e passa a abater a despesa; nunca conta nas duas.
- **Bruto sempre visível.** Qualquer relatório que mostre líquido mostra também bruto e reembolsado.
- **Mesma moeda.** Reembolso e despesa na mesma moeda; nunca se somam moedas.
- **Sem inferência.** O sistema pode **sugerir** candidatos (mesmo valor, mesmo beneficiário, janela de datas), mas só uma pessoa liga.

## 4. Modelo proposto

### Opção recomendada — ligação sobre créditos existentes (sem alterar enums)

Tabela nova `transaction_refund_links`:

| Campo | Regra |
| --- | --- |
| `id`, `householdId` | obrigatórios; todas as consultas filtram por `householdId` |
| `expenseTransactionId` | transação `EXPENSE` não cancelada do mesmo household |
| `creditTransactionId` | transação de **entrada** (`INCOME`) não cancelada do mesmo household; um crédito só tem **uma** ligação ativa |
| `amount` | `numeric(20,6)` > 0; ≤ valor do crédito; Σ das ligações ativas da despesa ≤ valor bruto da despesa |
| `currency` | igual à da despesa e à do crédito |
| `createdAt`, `createdBy`, `note` | auditoria |
| `unlinkedAt`, `unlinkedBy`, `unlinkReason` | desligar não apaga (histórico preservado) |

Efeitos:

- **Despesa líquida** = valor bruto − Σ ligações ativas. Calculada, nunca materializada.
- **Crédito ligado** deixa de contar como receita nos relatórios (exclusão por ligação ativa) e passa a abater a categoria da despesa.
- O crédito pode estar numa conta diferente da despesa (ex.: pagou no cartão, estorno no banco).
- **Reembolso parcial e múltiplo:** vários créditos para a mesma despesa; um crédito pode cobrir parte (a ligação guarda o `amount`; o resto do crédito continua receita não identificada).
- **Anular uma despesa** com ligações ativas é recusado: desligar primeiro, com motivo. **Anular um crédito** ligado desfaz a ligação com registo.

**Porquê esta opção:** não toca em registos históricos nem em importações antigas, não exige novo valor de enum, e o estado «identificado» é um facto separado e auditável. Cumpre o ponto 5 da decisão.

### Alternativa para mais tarde — `TransactionKind.REFUND`

Criar reembolsos novos como um tipo próprio (postings: conta `+v`, categoria da despesa `−v`), também com ligação. É uma alteração estrutural de enum (precisa de aprovação). Só compensa se o registo manual de reembolsos for frequente; a ligação por si já cobre os créditos importados. **Não recomendado agora.**

## 5. Impacto no código (a tratar na implementação)

| Área | Alteração | Risco |
| --- | --- | --- |
| Relatórios mensal/anual | Receita exclui créditos com ligação ativa; despesa líquida por categoria; colunas bruto / reembolsado / líquido | Médio — muda números apresentados; testes de regressão com checksums |
| Orçamentos | Gasto efetivo = bruto − reembolsos ligados **(ver Q1)**; mostrar bruto e reembolsado | Médio |
| Faturas de cartão | Um estorno no cartão já reduz o total (postings positivas na conta do cartão); a ligação só muda a análise por categoria, não o total da fatura | Baixo |
| Importação | **Nenhuma** alteração ao fluxo atual; passa a existir a ação «identificar como reembolso» depois | Nulo |
| Dashboard | Receita do mês sem créditos ligados | Baixo |
| Inbox | Item opcional «crédito possivelmente reembolsado» (sugestão, nunca automática) | Baixo |

## 6. API (proposta)

| Método e rota | Descrição | Erros |
| --- | --- | --- |
| `POST /refunds/links` | `{ expenseTransactionId, creditTransactionId, amount, note? }` | 404 de outro household; 400 moeda ≠; 400 excede o bruto restante; 400 crédito já ligado; 400 transação cancelada |
| `POST /refunds/links/:id/unlink` | `{ reason }`; não apaga | 404; 400 já desligada |
| `GET /transactions/:id/refunds` | Bruto, reembolsos ligados, líquido, origem de cada um | 404 |
| `GET /refunds/candidates?creditId=` | Despesas candidatas (sugestão; mesmo valor, beneficiário, janela) | — |

Concorrência: bloqueio `FOR NO KEY UPDATE` na despesa ao ligar (mesmo padrão do PR #16), para duas ligações simultâneas não excederem o bruto.

## 7. Cenários de teste (PostgreSQL real; escritos antes da implementação)

Identificadores usados em `apps/api/test/integration/refunds.itest.ts` (hoje `it.todo`).

**Regras de ligação**
- R1: ligar um crédito a uma despesa reduz a despesa líquida; bruto e reembolso ficam visíveis.
- R2: reembolso parcial; dois reembolsos somam ≤ bruto; o terceiro que excederia é recusado.
- R3: duas ligações simultâneas que juntas excederiam o bruto: só uma passa, sem 5xx.
- R4: crédito já ligado não se liga outra vez (nem em simultâneo).
- R5: moeda diferente recusada; EUR e BRL nunca se misturam.
- R6: despesa ou crédito cancelado recusado; anular despesa com ligação ativa recusado.
- R7: desligar preserva a linha (`unlinkedAt`, motivo, ator) e repõe a despesa líquida.

**Não quebrar o existente**
- H1: um crédito **não identificado** continua `INCOME` e continua a contar como receita; nada o liga sozinho.
- H2: importação de extrato antigo e confirmação continuam a funcionar sem alterações (regressão dos smokes).
- H3: nenhuma transação, posting ou categoria existente é alterada por criar ou desligar uma ligação (comparação de snapshot antes/depois, com conteúdo não vazio).
- H4: saldos de contas inalterados por ligar/desligar.

**Análise**
- A1: relatório mensal: receita exclui o crédito ligado; despesa líquida da categoria = bruto − reembolso; totais por moeda.
- A2: sem dupla contagem: receita + abatimento nunca contam o mesmo crédito duas vezes.
- A3: orçamento (conforme Q1) mostra bruto, reembolsado e líquido por categoria e moeda.
- A4: reembolso no cartão: total da fatura reduz-se (postings), e a análise por categoria reduz a despesa original.

**Isolamento e auditoria**
- I1: household B não liga, desliga nem lê ligações de A (404); não liga um crédito de B a uma despesa de A.
- I2: cada ligar/desligar gera auditoria na mesma transação; falha a meio não deixa meia ligação.

## 8. Questões para o proprietário (antes de implementar)

1. **Em que mês conta o reembolso nos relatórios e orçamentos?** (a) No mês **da despesa original** — o líquido da despesa fica correto, mas reabre meses já fechados e altera números históricos; (b) no mês **do reembolso** — preserva meses fechados, mas a categoria fica «menos gasta» só quando o estorno chega. Recomendo **(b) por omissão** para relatórios mensais e orçamentos, com a **visão por despesa** (líquido da própria despesa) sempre correta; (a) só se o proprietário o pedir, por ser reescrita analítica do passado.
2. Reembolso que cobre **mais** do que a despesa (ex.: devolução com juros)? Recomendo recusar o excedente na ligação; o resto do crédito fica receita não identificada.
3. Um estorno de **compra parcelada**: liga-se à parcela ou ao plano? Recomendo à **parcela** (é a transação do livro).
4. As sugestões de candidatos entram na Financial Inbox ou só num botão? Recomendo botão primeiro.

## 9. Plano de implementação (depois de aprovar)

1. Migration aditiva (`transaction_refund_links`), serviço de ligação com bloqueio e auditoria, API, testes R/H/I.
2. Relatórios: exclusão de créditos ligados e líquido por categoria (A1, A2, regressão dos relatórios existentes).
3. Orçamentos (A3), conforme Q1.
4. Ecrã: «identificar como reembolso» na lista de transações, com candidatos.
5. Candidatos na Inbox (opcional).

Cada passo é um PR pequeno, sem merge automático, com checksums antes/depois.
