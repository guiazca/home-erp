# Reembolsos — desenho e testes (antes da implementação)

**Estado:** **aprovado** pelo proprietário a 26 de novembro de 2026, com as
respostas da secção 8. Incremento do Gate 3 (financeiro). Decisão de arquitetura:
[ADR-0019](../decisions/ADR-0019-refund-links.md). O que está implementado, a
evidência e os limites: [estado](../operations/19-reembolsos.md).

## 1. Decisão funcional (do proprietário)

1. Um reembolso **identificado e ligado a uma despesa** reduz a **despesa líquida**
   dessa despesa, para efeitos analíticos.
2. Preservam-se o **valor bruto**, o **reembolso**, a **origem** e a **trilha de
   auditoria**.
3. Um reembolso **não é receita operacional**.
4. Um crédito **não identificado** não é tratado automaticamente como reembolso.
5. **Não** se quebram importações antigas nem se modificam registos históricos em silêncio.

## 2. Estado antes da implementação (verificado no código)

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

## 4. Modelo aprovado

### Ligação sobre créditos existentes (sem alterar enums)

Tabela nova `transaction_refund_links`. É uma relação **muitos-para-muitos**: uma
despesa recebe vários reembolsos e um reembolso reparte-se por várias despesas ou
prestações.

| Campo | Regra |
| --- | --- |
| `id`, `householdId` | obrigatórios; todas as consultas filtram por `householdId` |
| `expenseTransactionId` | transação `EXPENSE` ativa do mesmo household, que não seja ela própria um estorno, com **uma** linha de categoria |
| `creditTransactionId` | transação `INCOME` ativa do mesmo household |
| `amount` | `numeric(20,6)` > 0 |
| `currency` | igual à da despesa e à do crédito |
| `createdAt`, `createdByUserId`, `note` | auditoria |
| `unlinkedAt`, `unlinkedByUserId`, `unlinkReason` | desligar não apaga; o motivo é obrigatório |

**Limites**, verificados com as transações bloqueadas:

- Σ das ligações ativas de um **crédito** ≤ valor recebido;
- Σ das ligações ativas de uma **despesa** ≤ valor elegível = bruto − estornos
  ativos (cartões alimentação);
- no máximo **uma** ligação ativa por par crédito–despesa (índice único parcial).
  Para mudar o valor de um par, desfaz-se e liga-se de novo.

Efeitos:

- **Valores sempre calculados**, nunca guardados nas transações: bruto,
  reembolsado e líquido.
- A parte ligada de um crédito **deixa de contar como receita** e abate a despesa.
  **O excedente continua receita por identificar.**
- O crédito pode estar numa conta diferente da despesa (pagou no cartão,
  devolveram no banco). **Saldos, faturas de cartão e postings não mudam.**
- Uma distribuição por várias despesas é **atómica**: entra toda ou nada.
- **Anular uma despesa** com ligações ativas é recusado: desfazer primeiro.
  **Anular um crédito** ligado desfaz as ligações, com auditoria.
- Uma transação com ligações ativas **não se emparelha como transferência**.
- Um estorno de cartão alimentação não pode, somado aos reembolsos ligados,
  ultrapassar o bruto da compra.

**Porquê:** não toca em registos históricos nem em importações antigas, não exige
novo valor de enum, e «identificado» é um facto separado e auditável.

### Alternativa para mais tarde — `TransactionKind.REFUND`

Criar reembolsos novos como um tipo próprio (postings: conta `+v`, categoria da despesa `−v`), também com ligação. É uma alteração estrutural de enum (precisa de aprovação). Só compensa se o registo manual de reembolsos for frequente; a ligação por si já cobre os créditos importados. **Não recomendado agora.**

## 5. Impacto no código

| Área | Alteração |
| --- | --- |
| Relatórios mensal e anual (e CSV anual) | Receita sem a parte ligada; despesa **bruta**, **reembolsos** e **líquida**, no total e por categoria |
| Orçamentos | O gasto que conta para o limite é o líquido; mostram-se bruto e reembolsado |
| Dashboard | Receita do mês sem a parte ligada; despesa e maiores categorias líquidas |
| Faturas de cartão, saldos | Nenhuma alteração |
| Importação e exportação de movimentos | Nenhuma alteração: mostram os movimentos originais |
| Inbox | Nada (decisão 4A) |

**Mês (1B).** A parte ligada conta no mês do **crédito**. A categoria é a **atual**
da despesa. Por isso o líquido de uma categoria pode ficar **negativo** num mês.

**Vista por pessoa.** O abatimento segue quem **pagou a despesa**; a receita deixa
de contar na pessoa cuja conta recebeu o crédito. O total da família não muda
com a ligação.

**Câmbio.** O reembolso converte-se à taxa da data do **crédito**, quando houver.

## 6. API

| Método e rota | Descrição |
| --- | --- |
| `POST /refunds/links` | `{ creditTransactionId, allocations: [{ expenseTransactionId, amount }], note? }` |
| `POST /refunds/links/:id/unlink` | `{ reason }`; não apaga |
| `GET /transactions/:id/refunds` | Para uma despesa: bruto, estornos, reembolsos, líquido. Para um crédito: recebido, ligado, por identificar. Com o histórico de ligações |
| `GET /refunds/candidates?creditId=&search=` | Despesas candidatas. **Só sugere** (decisão 4A: a pedido, num botão) |

Erros: 404 para o que é de outro household; 400 para moeda diferente, tipo ou
estado inválido e limites excedidos; 409 para par já ligado.

Concorrência: `FOR UPDATE` no crédito e em todas as despesas, **por ordem de id**
(sem bloqueios cruzados), o mesmo bloqueio de linha que a anulação, o estorno e o
emparelhamento usam.

## 7. Cenários de teste (PostgreSQL real; escritos antes da implementação)

Identificadores usados em `apps/api/test/integration/refunds.itest.ts` (hoje `it.todo`).

**Regras de ligação**
- R1: ligar um crédito a uma despesa reduz a despesa líquida; bruto e reembolso ficam visíveis.
- R2: reembolso parcial; dois reembolsos somam ≤ bruto; o terceiro que excederia é recusado.
- R3: duas ligações simultâneas que juntas excederiam o bruto: só uma passa, sem 5xx.
- R4 (alterado): o **mesmo dinheiro** não se usa duas vezes: um crédito pode repartir-se
  por várias despesas, nunca acima do recebido; o mesmo par não se liga duas vezes,
  nem com pedidos simultâneos.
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
- A4: reembolso no cartão: o total da fatura é o que as postings já determinam (a ligação não o altera) e a análise por categoria reduz a despesa original.

**Isolamento e auditoria**
- I1: household B não liga, desliga nem lê ligações de A (404); não liga um crédito de B a uma despesa de A.
- I2: cada ligar/desligar gera auditoria na mesma transação; falha a meio não deixa meia ligação.

## 8. Decisões do proprietário (26/11/2026)

| # | Questão | Decisão |
| --- | --- | --- |
| 1 | Mês em que conta o reembolso | **1B:** no mês do reembolso |
| 2 | Reembolso acima da despesa | **2A:** liga-se até ao elegível; o excedente fica receita por identificar |
| 3 | Compra em prestações | **3A com repartição:** liga-se às prestações, e um reembolso pode repartir-se por várias |
| 4 | Onde aparecem as sugestões | **4A:** num botão |

A versão anterior deste documento dizia que um crédito só tinha uma ligação
ativa. Isso era incompatível com 3A e foi substituído.

Requisitos confirmados com as decisões: vários reembolsos parciais por despesa;
um reembolso repartido por várias despesas ou prestações; nunca acima do
recebido nem do elegível; excedente por identificar; desfazer com auditoria e
relatórios recalculados; originais intactos; nada ligado automaticamente; saldos
inalterados; bruto, reembolsos e líquido distintos nos relatórios.

## 9. Entrega

A versão anterior previa um PR por passo, sem merge automático. A implementação é
feita numa branch própria, em commits separados, e **a integração na `main`
depende do proprietário**. Mantém-se a comparação de impressões digitais antes e
depois. **A 26/11/2026 o proprietário autorizou a integração e o push, na
condição de todas as verificações passarem; passaram.**
