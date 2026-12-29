# Política de câmbio dos relatórios

Estado: **em vigor no código** desde 2026-11-20 (`apps/api/src/modules/finance/exchange-rates/rate-policy.ts`). Descreve o que existe.

## Duas coisas diferentes

|                       | Taxa efetiva da operação                                                | Taxa de relatório                                          |
| --------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| O que é               | Taxa realmente obtida numa transferência entre moedas (Brasil–Portugal) | Taxa manual usada só para converter valores nos relatórios |
| Onde vive             | Tabela `exchange_rates`, ligada aos lançamentos da transferência        | Tabela `reporting_rates`, por household                    |
| Quem a escreve        | `POST /transactions/transfer` (`exchangeRate`)                          | `POST /exchange-rates`                                     |
| Efeito nos relatórios | Nenhum: a transferência não é receita nem despesa                       | Converte despesas e receitas de moeda estrangeira          |

Uma nunca é usada no lugar da outra. A taxa efetiva de uma transferência não converte despesas não relacionadas.

## Registo de uma taxa de relatório

Obrigatórios: moeda de origem, moeda de destino (diferentes), taxa positiva (unidades de destino por 1 de origem, até 12 casas), data de referência e **fonte** (texto livre, p.ex. «consulta manual no site do banco»). Registos são só de acrescentar: não se editam nem apagam; uma correção é uma nova taxa para a mesma data (a mais recente prevalece).

## Política de conversão

Para um movimento em moeda X, com data D, e moeda base B:

1. Só se usa taxa **direta** X→B. Não se inverte (B→X) nem se encadeia.
2. Escolhe-se a taxa de data de referência **mais recente que não seja posterior a D**.
3. Essa taxa não pode ter mais de **31 dias** de antiguidade face a D.
4. Sem taxa que cumpra 2 e 3, o movimento fica **por converter**: não entra nos totais em moeda base.
5. Movimentos que já têm valor na moeda base mantêm-no.

A conversão é feita em memória no momento do relatório; nada é gravado nos lançamentos.

## O que o relatório mostra

- **Reembolsos ligados** ([ADR-0019](../decisions/ADR-0019-refund-links.md)) convertem-se à taxa da data do **crédito**.
- **Totais por moeda original** (receitas, despesas brutas, reembolsos, despesas líquidas, líquido, despesas por categoria), sempre completos, com ou sem taxas. EUR e BRL nunca se somam.
- **Resumo na moeda base**: só com o que foi convertido. Se houver movimentos por converter, o relatório diz quantos e quanto (por moeda) e que o total **não é completo**.
- **Taxas usadas**: par, taxa, data de referência, fonte e número de movimentos.
- **Saldos por moeda** (`/reports/balances`, `byCurrency`).

## Limitações conhecidas

- O relatório anual (`/reports/annual`) aplica as mesmas taxas de relatório que o mensal (`ratesUsed`, `conversionPolicy`) e tem totais por moeda original (`byCurrency`); o que não tem taxa válida fica em `unconverted`.
- O património (`netWorth`) em moeda base continua a usar só valores com `baseAmount`; não usa taxas de relatório.
