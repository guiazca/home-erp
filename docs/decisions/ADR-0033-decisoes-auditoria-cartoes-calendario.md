# ADR-0033 — Decisões da auditoria de cartões e calendário de 13/12/2026

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-12-13 |
| **Gate** | Fora de Gate: decisões de integridade durante o congelamento funcional, tomadas na auditoria exploratória |
| **Aprovador** | Proprietário, 13/12/2026 (decisões dadas em conversa, uma a uma) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

A [auditoria exploratória de 13/12/2026](../reports/auditoria-cartoes-calendario-2026-12-13.md)
testou cartões de crédito, cartões alimentação, contratos, recorrências e o
calendário numa base descartável com dados sintéticos. Não encontrou defeitos
financeiros que contrariem um ADR. Levantou seis pontos que exigiam uma decisão
do proprietário, e um defeito de contrato da API do calendário: as ocorrências
canceladas mantinham `outstanding` com o valor e `countsInTotal: true`, embora os
totais as excluíssem. A interface não mostrava esse valor, mas qualquer cliente
que somasse `outstanding` obtinha um número diferente do total.

## Decisão

1. **Sem cobranças retroativas automáticas.** Uma recorrência criada com data de
   início no passado não gera as cobranças dos períodos anteriores e não as
   assinala como em falta. Só se geram as datas futuras e os períodos seguintes à
   última cobrança existente.
2. **Saldo negativo permitido nos cartões alimentação**, incluindo depois de
   anular um carregamento que já foi gasto. O sistema mostra o saldo negativo em
   vez de bloquear, como aceite no [ADR-0017](ADR-0017-meal-benefit-cards.md).
3. **O limite de crédito do cartão é informativo.** Não bloqueia movimentos. Um
   aviso de ultrapassagem fica para evolução futura, registado no backlog
   ([plano de congelamento, secção Backlog](../plans/14-congelamento-funcional-1.0.0.md#backlog)).
4. **Semântica das ocorrências excluídas.** Uma linha do calendário pagada,
   cancelada ou informativa **nunca conta no total a pagar**. Por isso:
   - `countsInTotal` é `false` nessas linhas;
   - uma linha cancelada tem `outstanding` de `0.000000` (não deve nada).

   Os totais por moeda e o dashboard não mudam: já excluíam estas linhas por
   estado. A regra vive numa só função (`withTerminalStatusFlags`, em
   `apps/api/src/modules/finance/calendar/events.ts`), aplicada a todas as origens antes dos totais.
5. **Ocorrências distintas podem partilhar uma data.** Dois eventos (ou duas
   ocorrências de séries diferentes) no mesmo dia aparecem ambos e contam ambos.
   Não há deduplicação por data.
6. **Ocorrências vencidas mantêm-se** até serem liquidadas ou explicitamente
   canceladas. O tempo não as liquida nem as remove. Continuam a contar no total
   a pagar enquanto estiverem vencidas e não marcadas.

## Alternativas consideradas

### Alternativa A — Corrigir só a interface

Esconder o valor das linhas canceladas na lista. Recusada: o defeito está no
contrato da API, e a interface não é o único consumidor. Os totais e os campos
passariam a dizer coisas diferentes para quem usa a API.

### Alternativa B — Anular `outstanding` (null) nas linhas canceladas

Recusada: `null` significa «valor desconhecido» e a interface mostra «por saber»
nesses casos. Uma linha cancelada não é desconhecida, não deve nada.

### Alternativa C — Gerar cobranças retroativas

Recusada pelo proprietário (decisão 1). Criaria obrigações que o utilizador pode
não ter contraído, com efeito direto no total a pagar e nos alertas.

## Consequências

### Positivas

- Qualquer consumidor da API pode somar `outstanding` ou filtrar por
  `countsInTotal` e obter o mesmo número que os totais.
- As regras de saldo negativo, limite e vencidas ficam registadas em vez de
  implícitas no código.

### Negativas

- Uma linha paga passa a ter `countsInTotal: false`. Um consumidor que tratasse
  esse campo como «está pago» tem de ler `status`. O campo passa a significar
  «conta no total», não «é uma linha separada de outra fatura» nesses casos.
- Uma linha cancelada mostra `outstanding: 0.000000` na interface, onde antes
  mostrava o valor original. Na tabela «Por resolver» não aparece, porque só
  lista pendentes.
- Ocorrências vencidas que ninguém marca continuam a pesar no total a pagar.
  Quem usa o calendário para renda ou impostos tem de as marcar.

### Riscos aceites

- Saldo negativo num cartão alimentação, sem bloqueio. Se o saldo negativo
  resultar de um erro de registo, só se corrige com um movimento de ajuste ou
  anulação, não com bloqueio automático.
- Ocorrências no mesmo dia podem ser lançadas duas vezes por engano. O sistema
  não as deduplica por data (decisão 5).
- Recorrências criadas com data antiga não mostram os meses anteriores. Se o
  utilizador quiser esses meses, tem de os registar à mão.

## Quando reconsiderar

- Um consumidor da API que trate `countsInTotal` como «pago» e cause um total
  errado: reabrir a decisão 4.
- Um saldo negativo de cartão alimentação que cresça sem explicação em dados
  reais: reabrir a decisão 2 e avaliar um bloqueio.
- Um aviso de ultrapassagem do limite entrar no backlog como essencial para a
  1.0.0: reabrir a decisão 3.
- Um caso real de recorrência criada no passado que deixou de ser registado
  sem que ninguém desse por isso: reabrir a decisão 1.
