# Inventário de limites e paginação (issue #173)

Estado a 18/12/2026, verificado por leitura do código na `main`. Classificação:

- **Paginado** — lista navegável por cursor, com ordem total (`id` como desempate).
- **Intencional** — limite de análise, lote de processamento ou janela de comparação, documentado no código.
- **A decidir** — limite que pode esconder registos e exige desenho antes de alterar.

| Local | Limite | Classificação | Motivo |
| --- | --- | --- | --- |
| `imports/imports.service.ts` (histórico de lotes) | cursor, página máxima 200 | Paginado | Ordem por `createdAt` e `id`. |
| `bills/bills.service.ts` `history` | 36 faturas mais recentes | Intencional | Janela de comparação e gráfico (FIN-004). A lista navegável é `historyPage` (DE-12). |
| `bills/bills.service.ts` `historyPage` | cursor | Paginado | Lista de faturas de um fornecedor. |
| `cards/cards.service.ts` `unassignedMovements` | cursor, página máxima 200 | Paginado | O 200 é o tamanho máximo de página, não o total. |
| `recurring/recurring.service.ts` `listDismissed` | cursor | Paginado | Cobranças descartadas, com cursor validado por regra. |
| `contracts/contract-audit.service.ts` (lote de processamento) | `batchSize` | Intencional | Lote de leitura do processamento, não uma listagem. |
| `contracts/contracts.service.ts` `billsOfContract` | cursor | Paginado | Faturas de um contrato. |
| `transactions/transactions.service.ts` (sugestões de descrição) | `SIMILAR_ANALYSIS_LIMIT` | Intencional | Limite de análise de sugestões, não listagem de registos. |
| `refunds/refunds.service.ts` | `take: 500`, `MAX_CANDIDATES` | Intencional (confirmar) | Candidatos de análise de reembolsos. Confirmar com o proprietário que não é listagem. |
| `budgets/budgets.service.ts` | `take: 36` | A decidir | Já tratado pelo PR #237 (paginação de períodos por cursor). Não alterar aqui. |
| `imports/transfer-pairing.service.ts` | análise de 2.000 movimentos, com aviso `truncated` | A decidir | Paginar de forma ingénua pode perder pares nas fronteiras. Precisa de desenho próprio. |

## Próximos passos

1. Confirmar a classificação de `refunds` com o proprietário.
2. Decidir o desenho do emparelhamento de transferências (issue próprio).
3. Atualizar o catálogo de defeitos quando o #173 for fechado.

## Não verificado

- Comportamento em execução com PostgreSQL e dados de volume. A classificação é de código, não de medição.
