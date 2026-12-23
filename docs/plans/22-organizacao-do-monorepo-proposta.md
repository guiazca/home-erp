# Organização do monorepo: proposta (#103)

**Estado:** proposto. Nada foi movido. A reorganização de código só começa depois de aprovação do proprietário, como pede o próprio issue #103. Se for aprovada como decisão estrutural, passa a ADR próprio.

**Âmbito:** só a primeira etapa do #103 (inventário, diagnóstico e proposta). A segunda etapa, mover código, não está autorizada.

## Estado observado (22/12/2026, `main` em 6c21efb3)

| Área | Números | Observação |
| --- | --- | --- |
| `apps/api/src` | 38 módulos de domínio e 3 ficheiros na raiz (`main.ts`, `app.module.ts`, um `*.spec.ts`) | Módulos com nomes de domínio (`cards`, `ledger`, `recurring`), mais `shared`, `prisma`, `http`, `config`, `types`, `visibility` |
| `apps/web/src/pages` | 182 ficheiros numa só pasta | Mistura ecrãs, formulários, tabelas e testes, sem agrupamento por funcionalidade |
| `apps/web/src/ui` | `fields`, `feedback`, `patterns`, `primitives`, `stories` e ficheiros soltos | Estrutura razoável; `stories/` contém também um `.mdx` que importa um `.tsx` da mesma pasta |
| `apps/web/src/lib` | 29 ficheiros, com testes incluídos | Uma parte é de domínio (`contracts.ts`, `calendar.ts`, `investments.ts`, `refunds.ts`), outra é técnica (`api.ts`, `format.ts`, `amount.ts`) |
| `scripts/` | 66 ficheiros rastreados, quase todos sem subpastas | Ensaios, auditorias, E2E e release misturados. 11 não são citados em nenhum outro ficheiro rastreado |
| `deploy/` | 33 ficheiros, com `themes`, `themes-examples`, `mitigations`, `scripts` e `infisical` | Razoável; `themes` e `themes-examples` merecem nome claro sobre o que são |
| `docs/reports/` | 1138 ficheiros rastreados | Maior parte do repositório. Relatórios de QA, auditoria e sessões, a maioria sem atualização posterior |
| Ficheiros grandes | `transactions.service.ts` (1611 linhas), `BenefitCardsPage.tsx` (1010), `lib/api.ts` (916), `ContractsPage.tsx` (915), `ImportPage.tsx` (866) | Candidatos a divisão, por responsabilidade, em mudanças próprias |

## Problemas que importam

1. **Páginas planas.** Com 182 ficheiros numa só pasta, encontrar a tela de uma funcionalidade e os seus testes exige pesquisa. Não há fronteira entre ecrãs de domínios diferentes.
2. **`lib/` misturado.** Lógica de domínio (contratos, calendário, investimentos) está ao lado de utilitários técnicos. Isto empurra regra de negócio para a camada de interface, que o AGENTS.md proíbe.
3. **`scripts/` sem agrupamento.** Não há diferença visível entre um ensaio de CI, uma auditoria manual e um script de release. Não se sabe quais são obrigatórios.
4. **Scripts sem referência.** 11 scripts não são citados em lado nenhum. Não os apago sem decisão: podem ser executados à mão.
5. **`docs/reports/` sem triagem.** Relatórios antigos misturados com documentação viva. Não é arrumação de código, mas é a parte mais visível do repositório.

## Proposta

### Princípios

- Organizar por domínio e por responsabilidade, mantendo o monorepo atual (`pnpm`, sem ferramenta nova).
- Não criar camadas que não resolvam um problema atual (AGENTS.md, convenções de camadas).
- A fronteira da API continua a ser a do módulo NestJS. Não se mexe em contratos, rotas ou schema.
- Movimentos mecânicos e refatorações funcionais em commits separados, com `git mv` para preservar o histórico.

### Alvos, por ordem de risco baixo a alto

1. **`scripts/` em subpastas por função:** `ci/`, `e2e/`, `release/`, `smoke/`, `audit/`, `backup/`, `i18n/`. Atualizar `package.json`, `.github/workflows`, `ci-scope.sh` e os caminhos citados na documentação. Risco médio, por causa do CI.
2. **`apps/web/src/lib/` separado:** `lib/technical/` (`api.ts`, `format.ts`, `amount.ts`, `idempotency.ts`, `problem-text.ts`) e `lib/domain/` para lógica de domínio. Regra dura: nada de domínio em `ui/`. Risco baixo.
3. **`apps/web/src/pages/` por domínio:** `pages/cartoes/`, `pages/contratos/`, `pages/calendario/`, `pages/investimentos/`, `pages/relatorios/`, `pages/importacao/`, `pages/configuracoes/`. Cada pasta com o ecrã e os seus testes. Risco médio: muitos imports a atualizar, e rotas em `App.tsx`.
4. **Ficheiros grandes:** dividir `transactions.service.ts`, `BenefitCardsPage.tsx` e `lib/api.ts` por responsabilidade, um de cada vez, com a suíte completa a correr em cada passo. Risco alto em `transactions.service.ts`, que é a parte financeira mais sensível. Tratar como último passo e só com aprovação própria.
5. **`docs/reports/`:** arquivar em `docs/reports/archive/` o que já não é verdade, sem apagar. Não é arrumação de código, por isso sai desta proposta e vai para decisão do proprietário.

### O que não entra nesta proposta

- Scripts sem referência: decisão caso a caso, nunca apagados por esta proposta (AGENTS.md proíbe eliminar código sem autorização).
- Dependências, runtime, migrations e schema: fora do âmbito.
- Limpeza das worktrees em `.worktrees/` (cerca de 7 GB locais): operação local, com trabalho por confirmar. Não é tarefa de código.

## Plano incremental

Uma mudança por PR, na ordem acima, cada uma com CI verde e sem merge automático:

1. `scripts/` por função (com correção de referências).
2. `lib/` técnico e de domínio.
3. Ecrãs de `pages/` por domínio, um domínio por PR.
4. Ficheiros grandes, um por PR, começando por `lib/api.ts`.

Critério de parar: se uma etapa exigir mudar contratos da API, regras financeiras ou isolamento entre households, para e pede aprovação.

## Pedidos ao proprietário

- Aprovar a proposta, ou indicar que ordem e que alvos interessam.
- Decidir sobre `docs/reports/` (passo 5), que não é código.
- Decidir se `transactions.service.ts` entra nesta reorganização ou fica para depois.

## Referências

- [Issue #103](https://github.com/guiazca/home-erp/issues/103)
- [AGENTS.md](../../AGENTS.md): fronteiras de módulo, camadas, proibição de eliminar código sem autorização.
- [ADR-0049](../decisions/ADR-0049-desemparelhamento-reversivel-e-proveniencia.md): exemplo de ADR recente, para quando a proposta for aprovada como decisão.
