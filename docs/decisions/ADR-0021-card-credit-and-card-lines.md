# ADR-0021 — Cartões de crédito: saldo a favor transportado e movimentos confirmados por uma pessoa

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-11-26 |
| **Gate** | 3 |
| **Aprovador** | Proprietário (26/11/2026: C2-A, C3-B, C4-A, C5-A, C6-A) |
| **Substitui** | A regra provisória de 26/11 (`cardCredit: NOT_APPLIED`) |
| **Substituído por** | — |

## Contexto

Uma devolução só entrava na fatura se coubesse no que faltava pagar, e o
resultado dependia da **ordem** de registo: registada antes da primeira compra do
ciclo, nunca era aplicada.

## Decisão

### Saldo a favor (C2-A)

1. Uma devolução entra **sempre** na fatura do ciclo da sua data, criada se for
   preciso. O total de uma fatura pode ser negativo.
2. Faturas do cartão percorridas da mais antiga para a mais recente:

   ```
   aplicado    = min(saldo recebido, max(0, total − pago))
   em aberto   = max(0, total − pago − aplicado)
   a transitar = saldo recebido − aplicado + max(0, pago − total)
   ```

   É uma função só das somas de cada ciclo (`cards/statement-math.ts`): a ordem
   de registo não altera o resultado.
3. O saldo **só anda para a frente**: não liquida uma fatura anterior
   ([C8](../operations/21-duvidas-em-aberto.md)).
4. `creditBroughtForward` e `creditApplied` são guardados na fatura e
   recalculados, em toda a cadeia do cartão, a cada alteração. A migration
   preenche os dados existentes com a mesma conta.
5. Bloqueio **consultivo por cartão** até ao fim da transação, pedido antes de
   criar uma fatura. Substitui o bloqueio da linha de uma fatura.
6. Pagamentos, calendário e dashboard usam o mesmo «em aberto»; o saldo aplicado
   conta como liquidação. Um pagamento acima dele é recusado.
7. Um pagamento de fatura não tem linha de categoria: não é receita nem despesa.
   Os relatórios não mudam.

### Pessoas confirmam (C3-B, C4-A, C5-A, C6-A)

| Caso | Regra |
| --- | --- |
| Linha positiva importada num cartão | «Devolução», «pagamento» ou ignorar. O servidor sugere e explica; **nada vem escolhido**. Sem escolha, não é importada |
| Linha que é um pagamento já registado | Só se liga; criar outro é recusado |
| Pagamento novo na importação | Conta de origem e fatura escolhidas; mesmos limites de qualquer pagamento |
| Débito do banco emparelhado com entrada no cartão | Cria um **pagamento** da fatura confirmada (a mais antiga em dívida vem sugerida); recusado acima da dívida; os originais são anulados com revisão |
| Dinheiro que sai de um cartão | Nunca é metade de um par |
| «Registar devolução» na página do cartão | Receita no cartão e, se indicada a compra, ligação ([ADR-0019](ADR-0019-refund-links.md)) na mesma transação, até ao que a compra aceita; chave de idempotência |
| Movimentos antigos sem fatura | Listados com **antes e depois**; associados um a um, com revisão e auditoria |

Um pagamento sai sempre de uma conta **de ativo**: antes, a própria conta do
cartão era aceite como origem.

## Consequências e limites

- A API de receita deixa de devolver `cardCredit`.
- Uma fatura paga pode passar a ter saldo a favor, e uma seguinte, já paga com
  esse saldo, voltar a ter valor em aberto se a devolução for anulada.
- A dívida do cartão vem do livro e inclui as parcelas futuras; não é a soma do
  «em aberto» das faturas quando há movimentos sem fatura, transferências para o
  cartão ([C9](../operations/21-duvidas-em-aberto.md)) ou saldo posterior a uma
  fatura por pagar (C8).
- A lista «sem fatura» abrange compras e receitas, não transferências antigas.
- Uma linha ignorada volta a ser oferecida quando se carrega o ficheiro outra
  vez.

## Alternativas consideradas

Abater só a fatura seguinte quando é paga (dependia de eventos e da ordem);
saldo parado na fatura do ciclo; escolha manual por devolução; atribuir os
movimentos antigos em bloco.
