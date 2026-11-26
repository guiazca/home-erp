# ADR-0022 — Dinheiro devolvido numa fatura paga: a pessoa diz se a fatura foi reduzida ou se volta a haver dívida

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-11-26 |
| **Gate** | 3 |
| **Aprovador** | Proprietário (26/11/2026: C7-C) |
| **Substitui** | Em [ADR-0017](ADR-0017-meal-benefit-cards.md), só o efeito de um estorno no pago de uma fatura |
| **Substituído por** | — |

## Contexto

Quando volta dinheiro de um débito que pagou uma fatura, há duas situações que o
livro não distingue: o fornecedor **faturou menos** (nota de crédito), ou o
**pagamento foi devolvido** e o valor continua em dívida. Os reembolsos ligados
deixavam a fatura paga com uma nota; os estornos de cartão alimentação
reabriam-na sozinhos.

## Decisão

1. Reembolsos ligados e estornos são tratados **da mesma forma**.
2. O dinheiro devolvido consome primeiro o que o débito não atribuiu a faturas e
   depois o que cada fatura recebeu acima do seu total. Só o que faria o pago
   **descer abaixo do faturado** fica por esclarecer.
3. Enquanto não for esclarecido, a fatura **conta como estava** (paga) e mostra
   **«regularização pendente»** no calendário, na comparação, no histórico de
   faturas e em «Precisa de atenção». Nenhuma dívida nova é assumida.
4. Uma pessoa regista, no todo ou em partes, nunca acima do pendente:

   | Decisão | Faturado | Pago | Em dívida |
   | --- | --- | --- | --- |
   | Redução do valor faturado | desce | desce | não muda |
   | Devolução do pagamento | não muda | desce | sobe, e pode ficar vencida |

5. O total emitido e o livro **nunca são reescritos**. As decisões ficam em
   `bill_adjustments`; anular exige motivo e preserva a linha. Tudo auditado.
6. A comparação com o contrato usa o faturado **depois das reduções**.
7. Se o dinheiro devolvido deixar de cobrir uma decisão (ligação desfeita,
   movimento anulado, débito desligado ou redistribuído), as decisões a mais são
   anuladas, da mais recente para a mais antiga, **na mesma transação** e com
   auditoria. Uma decisão não passa em silêncio para outro dinheiro.
8. A atribuição de um débito a faturas conta-se sobre o débito **como saiu da
   conta**: atribuir antes ou depois de o dinheiro voltar dá o mesmo resultado.
9. A decisão e o que a pode invalidar bloqueiam a linha da fatura.

Cálculo único em `contracts/bill-settlement.ts`.

## Consequências e limites

- Faturas que um estorno tinha reaberto passam, com esta versão, a **pagas com
  regularização pendente**, até alguém responder.
- Uma redução só se regista sobre dinheiro devolvido. Uma nota de crédito sem
  devolução (antes de pagar) não está coberta: é funcionalidade nova.
- A regra de repartição por várias faturas é proporcional ao que cada uma conta
  como pago.
- O alerta em «Precisa de atenção» é criado ou fechado pelas ações que mudam o
  dinheiro devolvido; o aviso no calendário e na fatura é calculado em cada
  leitura.
- Os relatórios de despesa não mudam: seguem o dinheiro, não as faturas.

## Alternativas consideradas

Assumir sempre nova dívida (alarmes falsos com notas de crédito); assumir sempre
redução (esconde dívidas); perguntar só ao ligar o reembolso (não cobria
estornos nem ligações feitas antes da fatura).
