# ADR-0019 — Reembolsos são ligações analíticas entre um crédito e despesas

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-11-26 |
| **Gate** | 3 |
| **Aprovador** | Proprietário (26/11/2026: decisões 1B, 2A, 3A com repartição, 4A) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

Um estorno importado do banco entra como receita: infla a receita e não reduz a
despesa. O proprietário decidiu a 22/11 que um reembolso **identificado** reduz a
despesa líquida, sem reescrever registos contabilizados. Desenho e testes:
[10](../plans/10-reembolsos-desenho.md).

## Decisão

1. Um reembolso é uma **linha em `transaction_refund_links`**: parte de uma
   transação `INCOME` identificada como reembolso de uma transação `EXPENSE`. A
   relação é **muitos-para-muitos**.
2. **O ledger não muda.** Nenhuma posting, categoria, tipo, saldo ou fatura de
   cartão é alterada ao ligar ou desligar. Bruto, reembolsado e líquido são
   sempre calculados.
3. Σ ligações ativas ≤ valor recebido (por crédito) e ≤ bruto − estornos (por
   despesa). Uma só ligação ativa por par. O excedente continua receita.
4. A parte ligada conta no **mês do crédito**, na categoria **atual** da despesa.
   O líquido de uma categoria num mês pode ser negativo.
5. Na vista por pessoa, o abatimento segue quem **pagou a despesa**; a receita
   sai de quem recebeu o crédito. O total do household não muda. (Confirmado pelo
   proprietário a 26/11/2026.)
6. A conversão cambial usa a taxa da data do crédito.
7. **Só uma pessoa liga.** As sugestões são pedidas por um botão.
8. Desligar exige motivo e preserva a linha. Cada ligação e desligação é
   auditada na mesma transação.
9. Os limites verificam-se com `FOR UPDATE` no crédito e nas despesas, por ordem
   de id. A anulação, o emparelhamento de transferências e o estorno de cartão
   alimentação usam o mesmo bloqueio e respeitam as ligações. A base tem ainda um
   índice único parcial e `CHECK`.

> **26/11/2026:** uma devolução num cartão passa a entrar sempre na fatura do seu
> ciclo ([ADR-0021](ADR-0021-card-credit-and-card-lines.md)). Isso resulta do
> movimento no cartão, não da ligação: o ponto 2 mantém-se.

### C10 (26/11/2026): a ordem no tempo

Uma ligação é **recusada** quando o crédito é anterior à compra. Conta a data da
compra: numa compra parcelada, a data da compra e não o vencimento da prestação.
O mesmo dia é aceite. Vale para a ligação manual, a repartição (tudo ou nada) e
«Registar devolução». Ligações inválidas **anteriores** a esta regra não são
desfeitas sozinhas: o painel assinala-as para uma pessoa rever. O estorno de
cartão alimentação já tinha regra equivalente. Um fornecedor que credite antes
da compra não se pode ligar.

## Alternativas consideradas

### `TransactionKind.REFUND`

Obrigaria a criar movimentos novos ou a mudar o tipo de créditos já
contabilizados, e a alterar um enum. A ligação cobre os créditos importados sem
tocar em nada.

### Uma só ligação ativa por crédito (versão anterior do desenho)

Incompatível com a repartição de um reembolso por várias prestações.

### Ligar à compra parcelada inteira

Exigiria uma regra de repartição por parcelas e categorias. Ligar às parcelas usa
os lançamentos que existem no livro.

### Contar no mês da despesa

Reescrevia a análise de meses já vistos.

## Consequências

- `expenses` nos relatórios continua a ser o valor **líquido** (já descontava os
  estornos de cartão alimentação); acrescentam-se `grossExpenses` e `refunds`.
- O CSV anual ganha duas colunas **no fim** (`gross_expenses`, `refunds`).
- A auditoria de contratos e o pagamento de faturas de serviço consideram estas
  ligações. O que deixaria o pago abaixo do faturado fica por regularizar, tal
  como nos estornos de cartão alimentação
  ([ADR-0022](ADR-0022-bill-settlement.md)).
- O relatório de benefícios mostra o movimento do cartão; um reembolso recebido
  em dinheiro por uma compra feita com o cartão não volta ao cartão nem aparece
  nesse relatório.

## Quando reconsiderar

Se for frequente registar reembolsos sem crédito bancário (vales, créditos em
loja), ou se um reembolso em moeda diferente da despesa passar a ser um caso real.
