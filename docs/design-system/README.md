# Component Library e Storybook — documentação de trabalho

**Estado (19/12/2026):** Storybook local instalado e histórias para a maioria dos
componentes ([ADR-0043](../decisions/ADR-0043-design-system-storybook-e-acessibilidade.md)).
**Não existe** pacote próprio (`packages/ui`). Os documentos abaixo são de **05/12/2026 e
anteriores**: o estado atual está no ADR e no [plano 05](05-plano-de-implementacao.md).
Antes, o texto dizia que não havia Storybook nem dependências novas. Os componentes vivem em `apps/web/src/ui/`, conforme a
[proposta de 26/11](../plans/13-design-system-proposta.md) e o
[README de `ui/`](../../apps/web/src/ui/README.md).

Esta pasta reúne documentação complementar para a futura biblioteca e o Storybook.
O [plano mestre único](../plans/16-biblioteca-componentes-storybook.md) mantém o
estado das áreas, a ordem de trabalho e a continuidade das próximas execuções.
O [inventário de tokens](../plans/17-tokens-de-design.md) mantém os identificadores
T1–T7 e D-T1–D-T6 de referência. Nada aqui implementa ou aprova alterações.

## Documentos

| Documento | Conteúdo | Estado |
| --- | --- | --- |
| [01-inventario-e-tokens.md](01-inventario-e-tokens.md) | Medição de componentes, tokens e duplicações; propostas de tokens | Feito (05/12) |
| [02-padroes-de-componente.md](02-padroes-de-componente.md) | Contratos de props, estados, montantes, acessibilidade, modelo de ficha e lotes C1–C7 | Feito (06/12) |
| [03-acessibilidade-e-testes.md](03-acessibilidade-e-testes.md) | Diagnóstico de acessibilidade e testes dos componentes; lacunas A-L1 a A-L9; lotes A1 a A8 | Feito (10/12); lotes por fazer |
| [04-planeamento-storybook.md](04-planeamento-storybook.md) | Estado do Storybook, decisões D-S1 a D-S7, matriz de *stories*, relação com os testes e lotes S0 a S7 | Feito (14/12); Storybook local instalado em 19/12 ([ADR-0043](../decisions/ADR-0043-design-system-storybook-e-acessibilidade.md)); addon e CI por fazer |
| [05-plano-de-implementacao.md](05-plano-de-implementacao.md) | Ordem global dos lotes L1 a L25 em cinco fases, decisões que os desbloqueiam, duplicações e riscos | Feito (15/12); nada iniciado |
| [06-organizacao-no-monorepo.md](06-organizacao-no-monorepo.md) | Estrutura medida do monorepo, acoplamentos de `ui/`, critério de passagem a `packages/ui`, impacto em lint e CI, discrepâncias das ADR-0007 e ADR-0008, lotes M1 a M4 condicionais | Feito (16/12); nada iniciado |
| [07-necessidades-por-modulo.md](07-necessidades-por-modulo.md) | Necessidades de componentes por módulo, candidatos a componente, padrões de filtros e de pesquisa | Feito (18 a 20/12); nada implementado. R4 (`DateField`, D-M2) em [08](08-reconciliacao-pos-19-12.md) |
| [08-reconciliacao-pos-19-12.md](08-reconciliacao-pos-19-12.md) | Confronto dos documentos com o código após 19/12: afirmações desatualizadas, decisão pendente e números que não batem | Feito (21/12); R1 a R3 e R6 corrigidos (22/12); contagem de histórias resolvida (23/12); R5 por aplicar; R4 pendente |

A proposta de 26/11 continua a ser o documento de decisão. Este inventário
**não a substitui**: o que lá está desatualizado está assinalado aqui.

## Roteiro das execuções

Roteiro original desta medição, mantido como referência complementar. Para o
estado corrente e próximas ações, atualizar apenas o plano mestre 16. A organização
no monorepo já tem uma proposta nesse plano.

| Ordem | Área | Conteúdo previsto | Estado |
| --- | --- | --- | --- |
| 1 | Inventário e tokens | Componentes, duplicações, cores, tipografia, espaço, raio, sombra, ícones | **Feito** (`01`) |
| 2 | Organização no monorepo | Manter `ui/` ou passar a `packages/ui`; critério de passagem (segundo consumidor real); impacto no `pnpm -r` e no CI; se for preciso, ADR | **Feito** ([`06`](06-organizacao-no-monorepo.md), 16/12): recomendação manter em `apps/web`; decisões D-M1 a D-M5 |
| 3 | Padrões de componente | Contrato de props, estados (erro, vazio, carregamento, sucesso), montantes, nomes acessíveis, o que é e não é um componente | **Feito** (`02`) |
| 4 | Acessibilidade e testes | Teste de contraste ampliado, foco, teclado, leitor de ecrã (ainda não avaliado), o que o teste de componente prova e o que exige browser | **Diagnóstico feito** (`03`, 10/12); lotes A1 a A8 propostos |
| 5 | Planeamento do Storybook | Âmbito local, stories dos estados de erro, vazio, carregamento e montantes-limite (F-DS), sem alojamento externo, dependências a aprovar | **Feito** ([`04`](04-planeamento-storybook.md), 14/12) |
| 6 | Plano de implementação | Lotes pequenos, um componente ou uma página por PR, critérios e rollback | **Feito** ([`05`](05-plano-de-implementacao.md), 15/12) |

## Decisões em aberto

Não se decide nada nesta pasta sem o proprietário. Cada decisão tem um
caminho próprio:

1. **Storybook local: instalado (19/12, ADR-0043), com CI condicionado (S7) feito.** Por decidir:
   addon de acessibilidade (S5), com aprovação própria. Mandato F-DS: só local, sem Chromatic, sem
   alojamento externo.
2. **Reabrir a escolha de MUI (ADR-0003).** Mandato F-DS. Se mudar, é um ADR novo
   que substitui a parte relevante.
3. **Tema escuro com seletor manual** (D-T6 no documento 17).
4. **Iconografia**: sem ícones por agora; qualquer biblioteca é dependência.
5. **Agrupamento da navegação** (proposta de 26/11, secção 2): ainda sem decisão.

## Regras que esta documentação segue

- Estado atual e intenção futura estão em secções separadas, e o inventário
  mede o que existe.
- Não se repete conteúdo da proposta de 26/11: aponta-se para ela.
- Esta documentação não abre funcionalidades. A biblioteca melhora a manutenção e a
  consistência, não acrescenta ecrãs.
- Quando a biblioteca mudar de sítio ou ganhar pacote, o
  [estado atual](../operations/01-current-state.md) é atualizado nessa altura,
  não antes.
