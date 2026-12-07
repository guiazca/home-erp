# IMP-120 — movimento manual anterior à pré-visualização (possível duplicado)

Estado verificado por leitura de `origin/main` (`ee89a49`). Não foram executados testes de integração localmente (sem PostgreSQL nesta sessão); o único resultado de CI referido é o da PR #171.

## Estado atual

- **Recusa sem declaração (implementada).** Na confirmação, uma linha que coincide em valor com um movimento da mesma conta, a ±3 dias, é recusada salvo declaração explícita. Duas mensagens: «depois desta pré-visualização» (movimento criado após a pré-visualização) e «nesta conta há um movimento com este valor em datas próximas» (movimento já existente na pré-visualização). Código: `apps/api/src/imports/imports.service.ts` (`recordedNear`, confirmação).
- **Declaração auditada (implementada).** Cada declaração fica registada como `import.duplicate_declared` ou `import.duplicate_overridden`. Testes: `apps/api/test/integration/import-declarations.itest.ts`.
- **Duas linhas idênticas no mesmo ficheiro** são importadas como duas transações (testes «never refuses what this same confirmation created»).
- **Movimento manual legítimo com a mesma data:** recusado sem declaração; importado com `notRecordedMovement` (teste em `import-declarations.itest.ts`, ~linhas 208–215).

## Cobertura existente

- Caso «movimento manual anterior à pré-visualização» e janela de ±3 dias: `import-declarations.itest.ts` (~linhas 252–290).
- Caso «movimento posterior à pré-visualização»: `import-declarations.itest.ts` (~linhas 204–215).

## Lacunas

- Sem teste com a mesma data exata e declaração de movimento separado.
- Não verificado: se a interpretação «dois movimentos legítimos com o mesmo valor no mesmo dia continuam importáveis» significa «com declaração» (é o que o código faz) ou «sem declaração» (não é o que o código faz).

## Decisão pendente

O issue #120 permanece aberto até o proprietário decidir a regra:

1. **Com declaração explícita** — o comportamento atual satisfaz o issue; fecho com referência aos testes acima.
2. **Importável sem declaração** — é uma mudança de regra, não um defeito; exige decisão de negócio e código novo.

## Ligações

- PR #171 (teste de reprodução, falhou por asserção errada): fechado sem merge; a cobertura existe nos testes acima.
- Issue #166 (BE-1 do #120).
