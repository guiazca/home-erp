# Component Library e Storybook — documentação de trabalho

**Estado (05/12/2026):** só documentação. **Não existe** biblioteca de componentes
em pacote próprio (`packages/ui`), **não existe** Storybook e **não há dependências
novas**. Os componentes vivem em `apps/web/src/ui/`, conforme a
[proposta de 26/11](../plans/13-design-system-proposta.md) e o
[README de `ui/`](../../apps/web/src/ui/README.md).

Esta pasta é a fundação documental para a futura biblioteca e o Storybook. Não
implementa nada. A implementação depende de decisões do proprietário (secção 3)
e de um lote aprovado.

## Documentos

| Documento | Conteúdo | Estado |
| --- | --- | --- |
| [01-inventario-e-tokens.md](01-inventario-e-tokens.md) | Medição de componentes, tokens e duplicações; propostas de tokens | Feito (05/12) |

A proposta de 26/11 continua a ser o documento de decisão. Este inventário
**não a substitui**: o que lá está desatualizado está assinalado aqui.

## Roteiro das execuções

A missão é contínua. Cada execução escolhe uma área pequena, aprofunda-a e
atualiza esta secção.

| Ordem | Área | Conteúdo previsto | Estado |
| --- | --- | --- | --- |
| 1 | Inventário e tokens | Componentes, duplicações, cores, tipografia, espaço, raio, sombra, ícones | **Feito** (`01`) |
| 2 | Organização no monorepo | Manter `ui/` ou passar a `packages/ui`; critério de passagem (segundo consumidor real); impacto no `pnpm -r` e no CI; se for preciso, ADR | Pendente |
| 3 | Padrões de componente | Contrato de props, estados (erro, vazio, carregamento, sucesso), montantes, nomes acessíveis, o que é e não é um componente | Pendente |
| 4 | Acessibilidade e testes | Teste de contraste ampliado, foco, teclado, leitor de ecrã (ainda não avaliado), o que o teste de componente prova e o que exige browser | Pendente |
| 5 | Planeamento do Storybook | Âmbito local, stories dos estados de erro, vazio, carregamento e montantes-limite (F-DS), sem alojamento externo, dependências a aprovar | Pendente |
| 6 | Plano de implementação | Lotes pequenos, um componente ou uma página por PR, critérios e rollback | Pendente |

## Decisões em aberto

Não se decide nada nesta pasta sem o proprietário. Cada decisão tem um
caminho próprio:

1. **Storybook como dependência, e quando.** Já pedido na proposta de 26/11.
   Mandato F-DS: só local, sem Chromatic, sem alojamento externo.
2. **Reabrir a escolha de MUI (ADR-0003).** Mandato F-DS. Se mudar, é um ADR novo
   que substitui a parte relevante.
3. **Tema escuro com seletor manual** (T6 no inventário).
4. **Iconografia**: sem ícones por agora; qualquer biblioteca é dependência.
5. **Agrupamento da navegação** (proposta de 26/11, secção 2): ainda sem decisão.

## Regras que esta documentação segue

- Estado atual e intenção futura estão em secções separadas, e o inventário
  mede o que existe.
- Não se repete conteúdo da proposta de 26/11: aponta-se para ela.
- Congelamento funcional até à 1.0.0: esta documentação não abre funcionalidades.
  A biblioteca melhora a manutenção e a consistência, não acrescenta ecrãs.
- Quando a biblioteca mudar de sítio ou ganhar pacote, o
  [estado atual](../operations/01-current-state.md) é atualizado nessa altura,
  não antes.
