# 05 — Revisão das regras de negócio

Referência: `origin/main` em `0f8d6547`. Identificadores `FIN-nnn` em
[15-ISSUES-BACKLOG.md](15-ISSUES-BACKLOG.md). «Validado» quer dizer que existe um teste de integração
que afirma o comportamento e que esse teste passou nesta auditoria; não quer dizer que o fluxo foi
exercitado num browser.

## 1. Contas e caixas

| Regra | Estado | Onde |
| --- | --- | --- |
| Saldo = saldo inicial + Σ lançamentos não cancelados, nunca gravado | cumprida | `accounts/accounts.service.ts:61-109` |
| Dois saldos: de hoje (no fuso do household) e previsto | cumprida | idem |
| Saldo inicial só editável sem movimentos | cumprida, com lock | `accounts.service.ts:339-346` |
| Conta arquivada não recebe movimentos novos | cumprida no ledger; **falha** ao desemparelhar | FIN-018 |
| Combinação tipo/natureza coerente | **não validada** | FIN-024 |
| Encerrar conta; acerto de saldo como movimento | **ausente** | [14](14-MISSING-FEATURES.md) |
| Transferência entre contas numa só transação | cumprida | `ledger/ledger.service.ts:81-117` |
| Transferência entre moedas fecha em cada moeda | cumprida; taxa informativa não validada | FIN-020 |
| Transferência de ou para cartão de crédito recusada | cumprida | `transactions.service.ts:486-498` |

## 2. Contas a pagar

No Home ERP, «contas a pagar» são quatro coisas: faturas de cartão, faturas de serviço (com ou sem
contrato), cobranças previstas de recorrências e eventos manuais do calendário.

| Regra | Estado | Onde |
| --- | --- | --- |
| Pagamento de fatura de cartão nunca acima da dívida sem confirmação | cumprida, sob lock do cartão | `transactions.service.ts:669-815` |
| Pagamento parcial e estado «paga em parte» | cumprida | `cards/statement-math.ts` |
| Pagamento repetido sem chave (cliente de API) | **dois pagamentos parciais passam** | FIN-009 |
| Estado da fatura de cartão calculado na leitura, sem escrita | cumprida | `cards/statement-math.ts:65-75` |
| Compra a prestações: soma exata das parcelas | cumprida | `shared/money.ts:166-193` |
| Compra a prestações repetida | **duplica o plano inteiro** | FIN-002 |
| Anular um plano de prestações | **ausente** (parcela a parcela) | FIN-027 |
| Ligar débito a fatura de serviço: nunca acima do débito | cumprida, com CHECK e índice único | `contracts/contract-audit.service.ts:136-174` |
| Corrigir, anular ou detetar duplicado de fatura de serviço | **ausente** | FIN-004 |
| Regularização de fatura coerente com devoluções | cumprida | `contracts/bill-settlement.ts` |
| Cobrança prevista liquidada uma só vez | cumprida | `recurring/recurring.service.ts:798-939` |
| Anular o movimento reabre a cobrança | cumprida | `recurring/charge-alerts.ts:25-41` |
| Recorrência não duplica nem salta períodos | cumprida; saltos documentados | `docs/operations/17` |
| Alterar valor e pausar no mesmo pedido | cobrança de hoje não atualizada | FIN-040 |
| Liquidação parcial de cobrança; reverter descarte | **ausente** | [14](14-MISSING-FEATURES.md) |
| Juros, multas, descontos em pagamentos | **não existe o conceito** | [14](14-MISSING-FEATURES.md) |

## 3. Contas a receber

Não existe um módulo de contas a receber. Receitas são movimentos lançados quando acontecem. Uma
recorrência pode ser de receita e aparece no calendário, mas não há faturação a terceiros, clientes,
vencimentos de recebíveis, recebimento parcial nem baixa. Para um ERP doméstico é uma ausência
coerente; fica registada em [14](14-MISSING-FEATURES.md) como lacuna face ao enunciado da auditoria.

## 4. Fluxo de caixa e projeções

| Regra | Estado | Onde |
| --- | --- | --- |
| Calendário deriva de sete origens sem duplicar | não validada por execução | `calendar/calendar.service.ts:150-564` |
| Canceladas e descartadas fora dos totais | cumprida | `calendar/events.ts:85-92` |
| «Realizado» de recorrência paga | **usa o valor previsto; variável conta zero** | FIN-012 |
| Fatura de serviço duplicada | **conta duas vezes no comprometido** | FIN-004 |
| Variação face a fatura anterior de valor zero | nunca alerta | FIN-043 |

## 5. Categorias e orçamentos

| Regra | Estado | Onde |
| --- | --- | --- |
| Dois níveis; tipo igual ao da mãe | cumprida | `categories/categories.controller.ts` |
| Nome único entre raízes | **só na criação, sem índice** | FIN-022 |
| Arquivar mãe trata as filhas | **não** | FIN-022 |
| Regras e limites recusam categorias arquivadas ou de tipo errado | **não** | FIN-022 |
| Orçamento e relatório usam a mesma definição de gasto | cumprida | `budgets.service.ts:280-303`; `reports.service.ts:100-138` |
| Limite respeita as casas da moeda | **não** | FIN-032 |
| Gestão de categorias no web | **ausente** | [14](14-MISSING-FEATURES.md) |

## 6. Cancelamento, correção e estorno

| Regra | Estado | Onde |
| --- | --- | --- |
| Nada é apagado; cancelar guarda fotografia e motivo | cumprida | `transactions.service.ts:1254-1332` |
| Duplo cancelamento impossível | cumprida, validada | `concurrency.itest.ts:99-126` |
| Correção = cancelar e relançar na mesma transação | cumprida | `transactions.service.ts:1342-1376` |
| Correção de despesa **importada** preserva a ligação ao extrato | **não: a reimportação duplica** | FIN-001 |
| Correção de receita, transferência, compra em cartão | **ausente** (recusada) | [14](14-MISSING-FEATURES.md) |
| Reembolso nunca acima do elegível | cumprida, validada, com índice único parcial | `refunds/refunds.service.ts:82-127` |
| Cancelar transferência com par ativo recusado | cumprida para `TRANSFER`; **não** para pagamento de fatura | FIN-019 |
| Recategorizar um movimento cancelado | possível numa corrida | FIN-017 |

## 7. Importação e deteção de duplicados

| Regra | Estado | Onde |
| --- | --- | --- |
| Reimportar o mesmo ficheiro não duplica | cumprida, validada por execução | `imports/duplicate-rule.ts:82-157` |
| Reimportar depois de corrigir o valor | **duplica** | FIN-001 |
| Mesma linha com outro identificador bancário | **confirma sem declaração** | FIN-006 |
| Identificador constante em débitos mensais iguais | **falso duplicado** | FIN-014 |
| Documento fiscal da mesma compra que o extrato | **cria segunda despesa** | FIN-007 |
| Dia/mês nunca adivinhado | cumprida | `imports/csv-parser.ts:316-337` |
| Montante com três dígitos depois do separador | **aceite sem aviso** | FIN-013 |
| Moeda nunca convertida a 1:1 | cumprida | `imports/statement-rows.ts:104-113` |

## 8. Relatórios

| Regra | Estado | Onde |
| --- | --- | --- |
| Pagamento de fatura de cartão não conta como despesa | cumprida | `reports/reports.service.ts:93-139` |
| Reembolsos abatidos | cumprida | idem |
| Moedas nunca somadas sem conversão | cumprida | `reports/consolidated-report.ts` |
| Dashboard igual ao relatório mensal | **definições diferentes** | FIN-010 |
| Saldos com o mesmo corte em todos os ecrãs | **não** | FIN-011 |
| Exportação neutraliza fórmulas | cumprida | `reports/export-csv.ts:21-24` |

## 9. Cartões alimentação e investimentos

- Cartões alimentação: regras impostas no ledger; saldo negativo permitido por decisão (ADR-0033);
  validade informativa. Um saldo inicial negativo, que a edição aceita e a criação recusa, faz falhar
  a visão geral com erro 500 (FIN-003, confirmado por execução).
- Investimentos: só o registo de carteiras e ativos, em BRL, sem ligação ao ledger. Tudo o resto está
  ausente.

## 10. Dúvidas de produto

As regras cujo comportamento correto depende de uma decisão do proprietário estão reunidas em
[14-MISSING-FEATURES.md](14-MISSING-FEATURES.md), secção 3. Nenhuma foi tratada como defeito.

## 11. Apreciação

As regras centrais (soma zero, saldo derivado, cancelamento sem eliminação, limites de pagamento e de
reembolso, liquidação única) estão implementadas com cuidado e cobertas por testes de integração com
concorrência. As falhas estão nas margens entre funcionalidades: correção contra importação,
documento fiscal contra extrato, emparelhamento contra cancelamento, e num objeto (a fatura de
serviço) que nasceu sem ciclo de vida.

**Nota: 7 em 10.**
