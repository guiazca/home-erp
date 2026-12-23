# ADR-0050 — Visibilidade global do agregado

| Campo               | Valor                                                                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **Estado**          | Aceite                                                                                                                      |
| **Data**            | 2026-12-23                                                                                                                  |
| **Gate**            | 2 (autorização)                                                                                                             |
| **Aprovador**       | Proprietário, que pediu expressamente a alteração ao ADR-0046 (23/12/2026): «a visibilidade tem que ser global da família». |
| **Substitui**       | [ADR-0046](ADR-0046-visibilidade-contas-cartoes-por-titular.md)                                                             |
| **Substituído por** | —                                                                                                                           |

## Contexto

O [ADR-0046](ADR-0046-visibilidade-contas-cartoes-por-titular.md) limitou contas,
cartões e movimentos com titular aos membros que são esse titular. Esta restrição
não corresponde à forma como a família usa o Home ERP: o proprietário decidiu que
a visibilidade é global ao agregado.

## Decisão

1. Todos os membros do agregado (`OWNER`, `MEMBER` e `VIEWER`) veem todas as contas,
   cartões e movimentos do agregado, incluindo os que têm titular.
2. A visibilidade não depende do `personId` do membro. A titularidade continua a
   existir como dado (quem é o titular de uma conta ou cartão), mas não restringe
   a leitura.
3. O isolamento entre agregados não muda: cada leitura e escrita continua filtrada
   por `householdId` (invariante I1), e um identificador de outro agregado responde
   `404`.
4. Os helpers de `src/visibility/holder-visibility.ts` mantêm-se como ponto único de
   decisão. Hoje nenhum restringe. Uma política por titular, se for reintroduzida,
   exige nova decisão do proprietário.

### O que fica de fora desta decisão

- O calendário mantém a regra já aceite: eventos manuais, contratos e faturas são
  visíveis a todos os membros do agregado.
- Alterações de papéis e convites continuam regidas pelo
  [ADR-0035](ADR-0035-papeis-do-agregado.md).

## Consequências

- Deixa de haver testes negativos de visibilidade por titular. Os testes passam a
  afirmar a visibilidade global (`test/integration/global-visibility.itest.ts`) e
  mantêm o isolamento entre agregados.
- `TransactionsService.assertVisible` passa a verificar a pertença ao agregado antes
  de qualquer outra regra. Antes, com a visibilidade total, a verificação ficava
  sem nenhuma restrição para o `OWNER` e para quem não tinha contas ocultas.
- Alguns comentários no código ainda citam o ADR-0046 como regra de visibilidade.
  São comentários, não comportamento; ficam para uma limpeza posterior.
