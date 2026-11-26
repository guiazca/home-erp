# ADR-0024 — Uma fonte de compromissos, tarifas como despesa e proveniência das duas linhas importadas

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-11-26 |
| **Gate** | 3 |
| **Aprovador** | Proprietário (26/11/2026: D14, D15, D16) |
| **Substitui** | — |
| **Substituído por** | — |

## D14 — Compromissos

«Próximos 30 dias» do dashboard vem **do calendário**: o que sai nos próximos 30
dias e não está pago, cancelado, descartado ou é só informação. Passa a incluir
faturas de serviços e eventos manuais. Uma parcela dentro de uma fatura de cartão
aparece mas não soma. Os atrasados continuam só no calendário.

## D15 — Tarifas de transferência

A tarifa é **despesa** da sua categoria: dashboard, relatório mensal e anual,
orçamento e exportações. O valor transferido não é receita nem despesa. Conta
**uma vez**: na vista por pessoa, só para o titular da conta que pagou a tarifa.
No CSV simples, a tarifa sai em `fee_amount` e `fee_category` (colunas novas, no
fim) e a categoria da linha da transferência fica vazia. Continua a só poder ser
registada pela API.

## D16 — Proveniência

1. `transactions.importedRecordId` guarda a linha que criou ou primeiro ficou com
   o movimento; `imported_record_links` guarda as restantes.
2. Um movimento aceita **uma linha por conta**: a do banco e a do cartão (ou de
   outra conta) ficam ambas.
3. Conciliar dois movimentos importados passa as linhas de ambos para o
   movimento resultante.
4. Reimportar qualquer dos ficheiros reconhece a linha, também pelo identificador
   do banco. Anular o movimento liberta as linhas.
5. A migration recupera os pares **já conciliados**, a partir da nota do
   movimento, que identifica os dois originais.

⚠️ **Limite:** linhas que antes ficaram por ligar porque o movimento já tinha
outra não são ligadas sozinhas.
