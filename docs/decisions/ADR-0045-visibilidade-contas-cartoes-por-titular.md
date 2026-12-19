# ADR-0045 — Visibilidade de contas e cartões pessoais por titular

| Campo | Valor |
| --- | --- |
| **Estado** | Proposto |
| **Data** | 2026-12-19 |
| **Gate** | 2 (autorização) |
| **Aprovador** | — (pendente: decisão de política do proprietário) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

Hoje, todos os membros de um agregado veem todas as contas e todos os cartões. Isto
está registado como lacuna em [01-current-state](../operations/01-current-state.md)
e em [15-cartoes-alimentacao](../operations/15-cartoes-alimentacao.md).

Cada conta e cartão já tem um titular (`holderPersonId`); uma conta sem titular é
partilhada. Os papéis do agregado são `OWNER`, `MEMBER` e `VIEWER`
([ADR-0035](ADR-0035-papeis-do-agregado.md)).

A visibilidade tem de ser aplicada em todos os caminhos de leitura que expõem contas,
cartões ou movimentos: contas, transações, cartões, faturas, dashboard, relatórios,
calendário, recorrências, reembolsos, importações, transferências, contratos e
cartões alimentação. São cerca de quinze módulos. Aplicar a regra só num deles
deixaria os valores visíveis noutro, o que é pior do que não ter regra nenhuma.

## Decisão a tomar

Esta proposta **não está aceite**. A política tem de ser escolhida pelo proprietário
antes de qualquer implementação. A recomendação é a seguinte:

1. Uma conta ou cartão **com titular** é visível ao próprio titular (se tiver login
   no agregado) e ao `OWNER`.
2. Uma conta ou cartão **sem titular** é visível a todos os membros.
3. `MEMBER` e `VIEWER` que não são titulares não veem contas e cartões privados de
   outras pessoas, nem os movimentos, faturas e totais que deles dependem.
4. Os totais partilhados (património, dashboard consolidado) só incluem o que cada
   pessoa pode ver, ou então mostram uma linha explícita de «outras contas
   ocultas».

Alternativa a decidir: o `OWNER` não vê contas privadas de terceiros. Isto torna o
`OWNER` apenas administrativo e exige outra forma de recuperação.

## Consequências

- Exige ligar o membro ao `personId` no contexto de cada pedido. Hoje o contexto
  tem `userId` e `role`, mas não o `personId`.
- Exige testes negativos de isolamento por titular em cada módulo, além dos testes
  de isolamento por agregado já existentes.
- Enquanto não for aceite, a lacuna mantém-se e está registada nos documentos de
  estado.
