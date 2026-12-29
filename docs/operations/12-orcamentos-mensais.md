# Orçamentos mensais — regras e limitações

**Estado:** implementado na branch `feat/finance-monthly-budgets` (0.3.0, 2.ª entrega, issue #7). Descreve o que o código faz.

## Modelo

- Um limite mensal é uma linha por **(mês, categoria de despesa, moeda)**. A mesma categoria pode ter um limite em EUR e outro em BRL. Migration `20261122120000_budget_lines_per_currency` (substitui a unicidade `(orçamento, categoria)` por `(orçamento, categoria, moeda)`; as linhas existentes mantêm-se).
- Valores em `Decimal(20,6)`; a aritmética e as comparações usam `decimal.js`, nunca `number`. Os limiares são comparados por multiplicação (`gasto×100 ≥ limite×80`), sem divisões nem arredondamentos.
- O orçamento **só lê** as transações. Criar, editar ou eliminar um limite nunca altera um movimento.

## O que conta como gasto

| Situação                             | Conta?                           | Nota                                                                                                                                                                                      |
| ------------------------------------ | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Despesa (`EXPENSE`) não cancelada    | Sim                              | Na data da transação, na moeda da linha de categoria                                                                                                                                      |
| Compra no cartão                     | Sim, **na data da compra**       | O pagamento da fatura não conta (seria dupla contagem)                                                                                                                                    |
| Pagamento de fatura (`CARD_PAYMENT`) | Não                              | É liquidação de dívida, não despesa                                                                                                                                                       |
| Transferência entre contas           | Não                              | Nem as transferências entre moedas                                                                                                                                                        |
| Tarifa de uma transferência          | Sim                              | Na categoria da tarifa ([ADR-0024](../decisions/ADR-0024-commitments-fees-and-provenance.md))                                                                                             |
| Compra parcelada                     | Sim, **cada parcela no seu mês** | Cada parcela é uma transação com a sua data; não há "montante total" no mês da compra                                                                                                     |
| Estorno / reembolso                  | Sim, abate                       | Estorno lançado como linha negativa na categoria, e a parte de um crédito [ligada como reembolso](19-reembolsos.md), no mês do crédito. O gasto que conta é o líquido e pode ser negativo |
| Transação cancelada                  | Não                              |                                                                                                                                                                                           |
| Ajustes e saldos de abertura         | Não                              | Não têm categoria de despesa                                                                                                                                                              |
| Despesa noutra moeda                 | Só na secção dessa moeda         | EUR e BRL **nunca se somam**: cada moeda tem o seu estado e totais                                                                                                                        |

Despesas em categorias sem limite aparecem como «gasto sem limite», por moeda.

## Alertas

Calculados só sobre o **gasto efetivo**: `OK` abaixo de 80%; `NEAR` de 80% a menos de 100%; `OVER` a partir de 100% (a interface distingue «Limite atingido» de «Excedido» quando o disponível é negativo). A percentagem é truncada a uma casa (nunca mostra 100,0% antes de 100%).

«Comprometido» (cobranças recorrentes esperadas) é **informativo**: aparece na linha, mas não entra em disponível, percentagem nem alertas.

Conta no comprometido de um mês cada cobrança esperada com vencimento nesse mês
que tenha categoria:

- se uma **fatura do contrato a substitui** (a mesma regra do
  [calendário](17-calendario-financeiro.md)), conta **o que falta pagar da
  fatura**, e nada quando está paga, mesmo que a cobrança já tivesse sido dada
  como em falta;
- caso contrário, conta o valor esperado enquanto a cobrança estiver por chegar:
  de uma recorrência ativa, ou já vencida quando a recorrência foi pausada.

Paga, descartada ou dada como em falta sem fatura, não conta.

## Auditoria

`budget.limit.created|updated|removed`, na mesma transação da alteração. O campo `reason` guarda categoria, moeda e valor anterior/novo (os valores planeados são dados do household, não segredos). Editar para o mesmo valor não gera evento. Limites de meses passados podem ser editados — fica auditado.

## Concorrência

Criar o orçamento do mês usa `INSERT … ON CONFLICT DO NOTHING` seguido de `SELECT … FOR UPDATE`, que serializa edições do mesmo orçamento. (O `upsert` do Prisma falhava com violação de unicidade em pedidos simultâneos; apanhado pelos testes com PostgreSQL real.)

## Alterações de contrato face à versão anterior

- **Removido** `POST /budgets` (substituição em bloco das linhas). Substituído por `PUT /budgets/limits` e `DELETE /budgets/limits` (uma linha de cada vez), sem apagar as restantes.
- `GET /budgets/status` devolve `byCurrency[]` em vez de uma só moeda; `committedInstallments` desapareceu (todas as parcelas já têm transação e contam como gasto).
- Alertas passam de 85%/>100% para 80%/≥100%, e deixam de incluir o comprometido.

## Limitações conhecidas

- Limite só em subcategorias (como antes): não há agregação de subcategorias sob a categoria-mãe.
- Créditos importados do banco entram como receita e **não** abatem o gasto enquanto uma pessoa não os [ligar como reembolso](19-reembolsos.md).
- Sem cópia do orçamento do mês anterior, sem rollover, sem orçamento anual.
- Sem autorização por papel (dívida técnica já registada): qualquer membro do household edita limites.
- Sem conversão de moeda: o resumo é por moeda, não há total consolidado.
