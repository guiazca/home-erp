# IMP-120 — movimento manual anterior à pré-visualização (possível duplicado)

Estado verificado por leitura de `origin/main` (`ee89a49`). Não foram executados testes de integração localmente (sem PostgreSQL nesta sessão); o único resultado de CI referido é o da PR #171.

## Estado atual

- **Recusa sem declaração (implementada).** Na confirmação, uma linha que coincide em valor com um movimento da mesma conta, a ±3 dias, é recusada salvo declaração explícita. Duas mensagens: «depois desta pré-visualização» (movimento criado após a pré-visualização) e «nesta conta há um movimento com este valor em datas próximas» (movimento já existente na pré-visualização). Código: `apps/api/src/imports/imports.service.ts` (`recordedNear`, confirmação).
- **Declaração auditada (implementada).** Cada declaração fica registada como `import.duplicate_declared` ou `import.duplicate_overridden`. Testes: `apps/api/test/integration/import-declarations.itest.ts`.
- **Duas linhas idênticas no mesmo ficheiro** são importadas como duas transações (testes «never refuses what this same confirmation created»).
- **Movimento manual legítimo com a mesma data:** recusado sem declaração; importado com `notRecordedMovement`. O teste `refuses the line the preview flagged until the person says it is another movement, and audits that` em `import-declarations.itest.ts` cria o movimento manual e a linha do extrato em 10/11/2026, comprova uma única despesa e zero overrides antes da declaração, e duas despesas e um override depois.

## Cobertura existente

- Caso «movimento manual anterior à pré-visualização» e janela de ±3 dias: `import-declarations.itest.ts` (~linhas 252–290).
- Caso «movimento posterior à pré-visualização»: `import-declarations.itest.ts` (~linhas 204–215).

## Lacunas

- O teste de mesma data existe; não foi executado nesta revisão documental.
- Na interface, quando existe aviso de duplicado provável sem candidato de ligação, pode ser necessário receber uma recusa da API antes de apresentar a declaração. O teste de componente `import-declaration.test.tsx` confirma que a primeira seleção pode ser enviada sem `notRecordedMovement`. A declaração antecipada é trabalho residual da #170, a validar antes de fechar a issue principal.

## Regra em vigor e trabalho residual

A decisão escrita do proprietário de 1/12/2026 na #120 exige alerta e confirmação explícita quando existir possível duplicação, sem impedir movimentos legítimos. Assim, dois movimentos legítimos continuam importáveis mediante declaração quando sinalizados; duas linhas iguais no mesmo extrato continuam importáveis sem declaração quando não existe um movimento anterior correspondente. A formulação «sem exigir declaração» da #169 não deve substituir a regra vigente.

As subtarefas #166–#169 têm implementação ou cobertura existente a reconciliar; não duplicar desenvolvimento. A #170 deve verificar a lacuna de interface acima. Manter a #120 aberta até validar essa lacuna e reconciliar as subtarefas.

## Ligações

- PR #171 (teste de reprodução, falhou por asserção errada): fechado sem merge; a cobertura existe nos testes acima.
- Issue #166 (BE-1 do #120).
