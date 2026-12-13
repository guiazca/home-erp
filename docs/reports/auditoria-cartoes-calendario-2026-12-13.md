# Auditoria funcional exploratória: cartões, benefícios, contratos, recorrências e calendário

**Data:** 13/12/2026. **Estado:** concluída; resultado tratado no
[ADR-0033](../decisions/ADR-0033-decisoes-auditoria-cartoes-calendario.md).

Escrito para: o proprietário, e quem rever a correção do calendário.

## Âmbito e ambiente

- Commit testado: `3fb7d13` (`origin/main` nesse dia). Confirmado com `git ls-remote`
  depois de a ligação ao GitHub voltar.
- Worktree isolado da `origin/main`, PostgreSQL 17 descartável (contentor próprio,
  tmpfs, só em `127.0.0.1`, removido no fim), dados sintéticos (`@exemplo.local`).
- API e web em portas próprias, paradas no fim. Não se acedeu a produção nem aos
  contentores de outras sessões.
- Node 24 local; o CI usa Node 22. Não verificado em Node 22.
- Browser: calendário, dashboard e cartões de crédito. **Não verificados no
  browser**: contratos, recorrências, cartões alimentação e contas de serviços,
  só pela API.

## Método

Os valores esperados foram calculados por um oráculo escrito de raiz, a partir das
regras documentadas (ADR-0017, ADR-0021 e regras de datas: fecho inclusivo, vencimento
no mês seguinte quando `dueDay <= closingDay`, clamp ao último dia do mês). O oráculo
não importa código testado. Só o cliente HTTP é reutilizado.

Scripts em [auditoria-cartoes-calendario-2026-12-13/scripts/](auditoria-cartoes-calendario-2026-12-13/scripts/).

## Resultado

**Nenhum defeito financeiro confirmado que contrarie um ADR ou um invariante.**

Verificado sem desvio:

- Ciclos de fecho, incluindo fecho e vencimento a 31, fevereiro e mudança de ano.
- Parcelas que somam o total exato, também com plano de 7 partes.
- Pagamento parcial, excedente com `allowExcess` e chave, recusa de excedente sobre
  fatura posterior com anterior em dívida (C8), adiantamento para o ciclo em curso.
- Anulação de compra já paga, de pagamento com crédito transportado, de parcela, de
  devolução e de débito que liquidava uma fatura de contrato.
- Estorno de pagamento misto limitado ao que o cartão pagou; pagamento de cartão em
  moeda diferente da conta recusado.
- Contratos: desconto e tolerância nas fronteiras exatas (+2,00 sem alerta; +2,01 e
  -2,01 com alerta; desconto válido até 30/06 incluído). Alterar o preço recalcula as
  divergências.
- Série mensal iniciada a 31/01 sem deriva; ocorrência movida de 31/12 para 02/01
  aparece no ano seguinte.
- Totais do calendário, dashboard e cartões concordam entre si, também no browser.

## Pontos levantados e decisões

| # | Ponto | Decisão do proprietário (13/12/2026) | Estado |
| --- | --- | --- | --- |
| 1 | Recorrência criada com início no passado não gera cobranças anteriores | Não gerar cobranças retroativas automaticamente | Documentado (ADR-0033, doc. 17) |
| 2 | Saldo negativo em cartões alimentação, incluindo após anular carregamento gasto | Manter a possibilidade de saldo negativo | Documentado (ADR-0033, doc. 15) |
| 3 | Limite de crédito não bloqueia nem avisa | Limite informativo; aviso de ultrapassagem fica para evolução futura | Documentado; item no backlog ([doc. 14](../plans/14-congelamento-funcional-1.0.0.md#backlog)) |
| 4 | Ocorrências canceladas com `outstanding` e `countsInTotal: true` na API | Corrigir a semântica; preservar os totais; TDD | **Corrigido** (ver abaixo) |
| 5 | Duas ocorrências na mesma data | Permitir ocorrências distintas na mesma data | Confirmado por teste |
| 6 | Vencidas não marcadas | Mantêm-se até liquidadas ou canceladas | Confirmado por teste |

## Correção do ponto 4

Antes, uma linha `CANCELLED` mantinha `outstanding` com o valor original e
`countsInTotal: true`. Os totais e o dashboard excluíam-na por estado, mas os campos
diziam o contrário.

Depois, `withTerminalStatusFlags` ([`apps/api/src/calendar/events.ts`](../../apps/api/src/calendar/events.ts))
aplica-se a todas as origens antes dos totais. Uma linha `PAID`, `CANCELLED` ou `INFO`
tem `countsInTotal: false`; uma linha `CANCELLED` tem `outstanding: 0.000000`.

- TDD: quatro testes unitários novos falharam antes da função existir; depois
  passaram. Ficheiro: `apps/api/src/calendar/calendar.spec.ts`.
- Testes de integração novos contra PostgreSQL: uma ocorrência cancelada e outra com
  valor na mesma data (totais de 60,00 €); uma vencida que se mantém vencida até
  liquidada. Ficheiro: `apps/api/test/integration/calendar.itest.ts`.
- Os totais por moeda e o dashboard não mudam: já excluíam estas linhas por estado.
- A tabela «Por resolver» só recebe pendentes, por isso a interface não mostra o
  valor de uma linha cancelada. Não foi necessária nenhuma alteração na web.

## Erros do roteiro da auditoria (não são defeitos)

Registados para a evidência ser lida corretamente:

- Fecho de dezembro confundido com janeiro (fecho a 25/12, não 25/01).
- Devolução com categoria de despesa em vez de receita.
- `allowExcess` exige `idempotencyKey`; a mensagem de erro é genérica.
- Pagamento sem `statementId` é alocado à fatura mais antiga em dívida, como o
  ADR-0021 prevê.
- Anulação exige `reason` no corpo.
- Relatórios com `month=` exigem data civil completa.
- O calendário limita consultas a 400 dias.
- Contrato não tem `GET /contracts/:id`; a fatura paga-se em `POST /bills/:id/payments`.
- Oráculo do saldo de benefícios não contava um carregamento de 1,00 com a mesma chave.

Estes erros aparecem nos scripts (`part1-cards.mjs` contém expectativas corrigidas
depois; `part2`, `part3` e `part9` foram reescritos após as primeiras execuções).

## Reprodução

Pré-requisitos: PostgreSQL 17 descartável com base a terminar em `_it`; migrations
aplicadas com `DATABASE_URL` explícita; API com `API_PORT=3341`, `SESSION_SECRET`
aleatório e `NODE_ENV=development`.

```
cd docs/reports/auditoria-cartoes-calendario-2026-12-13/scripts
node part2-pay.mjs
```

Os scripts usam `BASE = http://127.0.0.1:3341` (em `lib.mjs`). Não correm contra a
base de desenvolvimento se a API apontar para ela; confirmar a `DATABASE_URL` da API
antes de correr.

## Limitações

- Não se testou em Node 22 nem no CI.
- O browser não cobriu contratos, recorrências, cartões alimentação nem contas de serviços.
- O limite de crédito e o aviso de ultrapassagem não foram implementados, por decisão.
