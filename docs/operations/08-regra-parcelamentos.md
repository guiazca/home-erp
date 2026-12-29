# Regra de parcelamento em cartão (0.2.0)

**Decisão do proprietário** (issue #3): a 1.ª parcela entra na fatura do ciclo da compra, conforme o dia de fecho do cartão.

## Regra implementada

| Cartão com fecho a 20         | 1.ª parcela entra na fatura que fecha em |
| ----------------------------- | ---------------------------------------- |
| Compra a 10/11                | 20/11                                    |
| Compra a 20/11 (dia do fecho) | 20/11                                    |
| Compra a 25/11                | 20/12                                    |
| Compra a 25/12                | 20/01 do ano seguinte                    |

- Cada parcela seguinte entra na fatura do mês a seguir. O dia de fecho 29–31 resolve para o último dia do mês.
- A data da parcela (e do lançamento) é o **vencimento** da fatura em que entra, como antes.
- O cálculo está em `installmentCycles` (`apps/api/src/shared/dates.ts`), não no frontend.
- **Ajuste explícito:** `POST /transactions/installment-purchase` aceita `firstStatementMonth` (`YYYY-MM`), o mês em que fecha a fatura da 1.ª parcela. Substitui o antigo `firstDueDate` (que nunca teve ecrã).
- A soma das parcelas é exata (o resto é distribuído, uma unidade mínima de cada vez, pelas últimas parcelas, e a diferença entre a maior e a menor é no máximo uma unidade mínima; ver `splitIntoInstallments`).
- A dívida atual do cartão continua a incluir as parcelas futuras (já lançadas no livro), por isso `limite disponível = limite − dívida atual` mantém-se coerente.

## Pagamento de fatura sem `statementId`

Antes: sem fatura indicada, o pagamento ia para a fatura do ciclo da _data de pagamento_ e não tinha teto. Agora: vai para a fatura **mais antiga com valor em dívida** e é recusado (400) se exceder o que falta nessa fatura (a mensagem sugere indicar a fatura ou pagar em partes). Cartão sem dívida: 400.

## Dados antigos — nada foi alterado

Os planos criados antes da 0.2.0 puseram a 1.ª parcela na fatura _seguinte_. **Não há migração automática**: mudar lançamentos já contabilizados alteraria dívida prevista e faturas sem o proprietário ver. Para identificar os planos afetados (só leitura, na base de dados):

```sql
select p.id, p.description, p.purchase_date, min(s.closing_date) as first_statement_closing
from installment_plans p
join installments i on i.plan_id = p.id and i.sequence = 1
join card_statements s on s.id = i.card_statement_id
group by p.id, p.description, p.purchase_date
order by p.purchase_date;
```

Compare `first_statement_closing` com o fecho do ciclo da `purchase_date`. Se a diferença for de um mês, o plano segue a regra antiga; a correção deve ser decidida plano a plano (anular e recriar com `firstStatementMonth`, que fica auditado).

## Limite do ajuste (decisão de 28/11/2026)

`firstStatementMonth` não pode ser de um mês anterior ao mês civil da compra. O
mês da própria compra é aceite, mesmo que o fecho desse mês já tenha passado. O
total e o valor financiado não têm mais casas do que a moeda, e o financiado não
pode ser inferior ao total.

## Testes

`shared/dates.spec.ts`, `transactions/installment-purchase.spec.ts`, `transactions/transaction-validation.spec.ts` e a secção 4 de `scripts/audit-functional.mjs` (integração com PostgreSQL).
