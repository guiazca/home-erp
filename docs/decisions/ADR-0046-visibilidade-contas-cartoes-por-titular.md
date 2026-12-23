# ADR-0046 — Visibilidade de contas e cartões pessoais por titular

| Campo               | Valor                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Estado**          | Substituído pelo [ADR-0050](ADR-0050-visibilidade-global-do-agregado.md) (23/12/2026)                                                            |
| **Data**            | 2026-12-19                                                                                                                                       |
| **Gate**            | 2 (autorização)                                                                                                                                  |
| **Aprovador**       | Proprietário, que pediu para resolver a lacuna sem decisões adicionais suas (19/12/2026). Qualquer alteração à política precisa de nova decisão. |
| **Substitui**       | —                                                                                                                                                |
| **Substituído por** | [ADR-0050](ADR-0050-visibilidade-global-do-agregado.md)                                                                                          |

## Contexto

Antes desta decisão, todos os membros de um agregado viam todas as contas e todos os
cartões. A lacuna estava registada em [01-current-state](../operations/01-current-state.md)
e em [15-cartoes-alimentacao](../operations/15-cartoes-alimentacao.md).

Cada conta e cartão tem um titular (`holderPersonId`); uma conta sem titular é
partilhada. Os papéis do agregado são `OWNER`, `MEMBER` e `VIEWER`
([ADR-0035](ADR-0035-papeis-do-agregado.md)).

A visibilidade tem de ser aplicada em todos os caminhos de leitura que expõem contas,
cartões ou movimentos. Aplicar a regra só num módulo deixaria os valores visíveis
noutro, o que é pior do que não ter regra nenhuma.

## Decisão

1. O `OWNER` vê todas as contas, cartões e movimentos do agregado.
2. Uma conta ou cartão **sem titular** é visível a todos os membros.
3. Uma conta ou cartão **com titular** é visível a `MEMBER` e `VIEWER` apenas quando o
   `personId` do membro é o titular. Um membro sem pessoa ligada só vê contas partilhadas.
4. Um movimento que toque numa conta oculta fica oculto por inteiro, em todas as
   listas, totais, relatórios, exportações, dashboard, calendário, reembolsos,
   transferências, orçamentos, recorrências e importações. Não se mostra linha parcial.
5. Acesso direto a um recurso oculto responde `404`, o mesmo padrão do isolamento entre
   agregados. Escritas sobre recursos ocultos e pagamentos ou transferências com origem
   ou destino oculto são recusados na fronteira do controlador.
6. Os totais de dashboard, saldos e relatórios incluem só o que o utilizador pode ver.

### Fora desta política (limites conhecidos)

- **Contratos, faturas (bills) e eventos manuais do calendário** não são filtrados. São
  obrigações do agregado, não saldos pessoais. Isto mantém-se até o proprietário decidir
  o contrário.
- **Alertas de validade de cartões alimentação** na caixa de entrada usam só os cartões
  partilhados, para não gerar avisos familiares sobre cartões de uma pessoa.
- **Saldo de conta partilhada** inclui todos os seus lançamentos, também as transferências para contas ocultas. Quem vê a conta partilhada vê o saldo dela, e por isso vê que saiu dinheiro, mas não vê a conta de destino nem o movimento.
- **Investimentos, categorização e pessoas** ficam fora do âmbito desta decisão.

## Alternativa rejeitada

O `OWNER` não ver contas privadas de terceiros. Rejeitada nesta entrega: o `OWNER` é o
administrador do agregado e precisa de poder recuperar e corrigir dados. Pode ser
revista por nova decisão.

## Consequências

- O contexto autenticado passa a incluir `personId` (ver `AuthenticatedContext`).
- A lógica de visibilidade vive em `src/visibility/holder-visibility.ts`. Vive fora de
  `shared/` porque consulta tabelas Prisma, o que essa pasta não pode fazer
  ([ADR-0005](ADR-0005-prisma-orm.md)).
- Os testes negativos de isolamento por titular cobrem contas, movimentos, cartões e
  totais (dashboard e relatório mensal) em `test/integration/holder-visibility.itest.ts`.
  Os restantes módulos que leem dados privados (reembolsos, transferências, recorrências,
  orçamentos, calendário, importações e caixa de entrada) aplicam a mesma função, mas
  ainda não têm teste negativo dedicado. Fica como lacuna declarada.
- Um membro com titular diferente não consegue listar nem abrir contas de outra pessoa,
  mesmo conhecendo o identificador.
