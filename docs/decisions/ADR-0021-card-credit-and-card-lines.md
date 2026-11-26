# ADR-0021 — Cartões de crédito: saldo a favor transportado e movimentos confirmados por uma pessoa

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-11-26 |
| **Gate** | 3 |
| **Aprovador** | Proprietário (26/11/2026: C2-A, C3-B, C4-A, C5-A, C6-A; depois C8 e C9) |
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
3. O saldo **só anda para a frente**: não liquida uma fatura anterior. **C8**
   (proprietário): manter assim **até validação com um extrato bancário real**.
4. `creditBroughtForward` e `creditApplied` são guardados na fatura e
   recalculados, em toda a cadeia do cartão, a cada alteração. A migration
   preenche os dados existentes com a mesma conta.
5. Bloqueio **consultivo por cartão** até ao fim da transação, pedido antes de
   criar uma fatura. Substitui o bloqueio da linha de uma fatura.
6. Pagamentos, calendário e dashboard usam o mesmo «em aberto»; o saldo aplicado
   conta como liquidação. Um pagamento acima dele é recusado, salvo confirmação
   (ver «Pagamentos», C9).
7. Um pagamento de fatura não tem linha de categoria: não é receita nem despesa.
   Os relatórios não mudam.

### Pessoas confirmam (C3-B, C4-A, C5-A, C6-A)

| Caso | Regra |
| --- | --- |
| Linha positiva importada num cartão | «Devolução», «pagamento» ou ignorar. O servidor sugere e explica; **nada vem escolhido**. Sem escolha, não é importada |
| Linha que é um pagamento já registado | Só se liga; criar outro é recusado |
| Pagamento novo na importação | Conta de origem e fatura (ou «antecipado») escolhidas; mesmas regras de qualquer pagamento |
| Débito do banco emparelhado com entrada no cartão | Cria um **pagamento** da fatura confirmada (a mais antiga em dívida vem sugerida); acima da dívida só com confirmação; os originais são anulados com revisão |
| Dinheiro que sai de um cartão | Nunca é metade de um par |
| «Registar devolução» na página do cartão | Receita no cartão e, se indicada a compra, ligação ([ADR-0019](ADR-0019-refund-links.md)) na mesma transação, até ao que a compra aceita; chave de idempotência |
| Movimentos antigos sem fatura | Listados com **antes e depois**; associados um a um, com revisão e auditoria |

Um pagamento sai sempre de uma conta **de ativo**: antes, a própria conta do
cartão era aceite como origem.

### Pagamentos: um só caminho (C9, 26/11/2026)

1. Uma **transferência** cujo destino é a conta de um cartão é recusada, também
   entre moedas. No formulário de transferência, o cartão aparece como destino e
   abre o **pagamento do cartão**. De outra moeda, transfere-se primeiro para uma
   conta na moeda do cartão. (Uma conta do tipo «cartão» criada sem cartão não
   tem faturas e continua a aceitar transferências.)
2. O pagamento é **um** movimento: sai do banco e abate a dívida. Sem linha de
   categoria: nunca é receita nem despesa.

| Caso | Regra |
| --- | --- |
| Parcial | Livre, até ao que a fatura pede |
| Acima do que a fatura pede | Só com **confirmação explícita**; o excedente passa a saldo a favor e paga as faturas seguintes |
| Excedente numa fatura posterior com uma anterior em dívida | Recusado: o excedente não pagaria a anterior (C8) |
| Antecipado, sem nada em dívida | Só com confirmação; fica na fatura do **último ciclo já fechado**, para o saldo chegar ao ciclo em curso e às compras desse ciclo registadas depois |
| Envio repetido | Chave de idempotência, obrigatória para pagar a mais |

3. **O mesmo dinheiro não entra duas vezes** (importações e conciliação, com uma
   janela de 5 dias e o mesmo valor):

| Já existe | Chega | Resultado |
| --- | --- | --- |
| Pagamento já registado, de qualquer origem | Linha do banco ou do cartão que ainda não tenha par | Não vem selecionada; pode **ligar-se** ao pagamento, que fica com as linhas dos dois lados ([ADR-0024](ADR-0024-commitments-fees-and-provenance.md)). Criar outro só se a pessoa disser que é outro movimento |
| Despesa na conta do banco | Linha de pagamento no cartão | Recusada até anular a despesa, ou «outro movimento» |

**Confirmado pelo proprietário (26/11/2026)** quanto às quatro regras
complementares da C9: confirmação para pagar a mais ou adiantado; excedente
recusado com fatura anterior em dívida; adiantamento no último ciclo fechado,
**sujeito a validação bancária futura**; e a deteção de duplicados (mesmo valor,
até 5 dias) é uma **sugestão**. Nunca liga nem descarta nada sozinha: avisa e
pede que a pessoa diga se é o mesmo movimento ou outro.

## Consequências e limites

- A API de receita deixa de devolver `cardCredit`.
- Uma fatura paga pode passar a ter saldo a favor, e uma seguinte, já paga com
  esse saldo, voltar a ter valor em aberto se a devolução for anulada.
- A dívida do cartão vem do livro e inclui as parcelas futuras; não é a soma do
  «em aberto» das faturas quando há movimentos sem fatura, transferências
  **antigas** para o cartão ou saldo posterior a uma fatura por pagar (C8).
- Transferências antigas para um cartão **não são reescritas**: para a fatura as
  ver, anula-se a transferência e regista-se o pagamento.
- **C11** (26/11/2026): uma transferência **a partir** de uma conta de cartão de
  crédito é recusada. Adiantamentos de dinheiro são funcionalidade futura.
- Sem fatura escolhida, um pagamento vai para a mais antiga em dívida **no
  momento do registo**. Uma compra de um ciclo anterior registada depois não é
  paga por um excedente colocado numa fatura posterior (C8).
- A proteção contra duplicados compara valor, conta e datas: não deteta o mesmo
  pagamento com outro valor ou com mais de 5 dias de diferença. O pagamento
  **manual** não é comparado com despesas já registadas.
- A lista «sem fatura» abrange compras e receitas, não transferências antigas.
- Uma linha ignorada volta a ser oferecida quando se carrega o ficheiro outra
  vez.

## Alternativas consideradas

Abater só a fatura seguinte quando é paga (dependia de eventos e da ordem);
saldo parado na fatura do ciclo; escolha manual por devolução; atribuir os
movimentos antigos em bloco.

## Confirmação do proprietário (26/11/2026)

Interpretações da implementação aprovadas: a deteção de duplicados como simples sugestão.
