# ADR-0039 — Storybook local e regras de acessibilidade em `apps/web`, sem pacote `packages/ui`

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite (19/12/2026), limitado ao âmbito desta entrega |
| **Data** | 2026-12-19 |
| **Gate** | — (congelamento funcional levantado pelo proprietário para esta entrega) |
| **Aprovador** | Proprietário, pedido de 19/12/2026 («faz tudo, mas não migra os componentes»). Interpretado como aceitação das recomendações escritas nos documentos de origem (D-S1, D-S4, D-S5, D-S6 só com script local, D-A1, D-A2 em 2.2 AA, D-A3, D-T6) |
| **Estende** | [ADR-0003](ADR-0003-react-vite-frontend.md) (sem reabrir a escolha do design system: MUI continua fora) e [ADR-0007](ADR-0007-pnpm-workspaces-monorepo.md) (sem novo pacote) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

A Component Library vive em `apps/web/src/ui/` desde 26/11/2026, com tokens em
`apps/web/src/styles.css`. Os planos de 05 a 17 de dezembro deixaram as decisões
prontas, mas em aberto. Não existia Storybook, nem regra de lint de acessibilidade,
nem tema escuro forçado, nem ligação para saltar conteúdo. Restrições: sem dados
reais, sem alojamento externo, sem migração de páginas nesta entrega e sem dependências
sem registo.

## Decisão

1. **Storybook 11.0.7 com `@storybook/react-vite`**, dependências de desenvolvimento em
   `apps/web`, sobre o Vite 6 já instalado. Scripts `pnpm --filter @home-erp/web storybook`
   (servidor local) e `build-storybook` (saída em `apps/web/storybook-static/`, ignorada
   pelo Git). Telemetria desativada em `.storybook/main.ts`. **Atualização de 19/12/2026:**
   o CI corre `build-storybook` só quando mudam componentes, histórias, configuração do
   Storybook ou `styles.css` (`scripts/ci-scope.sh`, saída `storybook`), não em todos os PR.
2. **Histórias em `apps/web/src/ui/stories/`**, com dados sintéticos e um ficheiro por
   família, porque o formato CSF tem uma exportação por omissão por ficheiro. Pastas por
   camada (`primitivos/`, `campos/`, `feedback/`, `padroes/`) e `visao-geral/` com páginas
   MDX. **Atualização de 19/12/2026:** os 19 componentes exportados por `ui/index.tsx`
   têm história com `autodocs` (página de documentação via `@storybook/addon-docs`,
   aprovado pelo proprietário), incluindo `DataTable` e `NavMenu`, que antes ficavam de
   fora (D-S7). Um teste (`ui/completude.test.ts`) falha se um componente novo não tiver
   história com documentação.
3. **Tema forçado.** Feito com `color-scheme` e `light-dark()`, sem bloco duplicado.
   Ver [ADR-0040](ADR-0040-tokens-de-tema-com-light-dark.md), que substitui o espelho manual
   descrito anteriormente.
4. **Acessibilidade.** `eslint-plugin-jsx-a11y` 6.10.2 na raiz, com um conjunto reduzido
   de regras (texto alternativo, ARIA válido, `lang`, títulos de iframe e `tabindex`
   positivo). Ligação «Saltar para o conteúdo» no `App`, com `id="conteudo"` no `<main>`.
   WCAG 2.2 AA é a referência (D-A2). A fronteira dos campos já cumpre 3:1 desde UI-012
   (`--color-field-border`).
5. **Tokens.** Removidos os tokens sem uso (`--shadow-sm`, `--shadow-md`, `--font-mono`,
   D-T1 e D-T2). Acrescentados `--leading-normal`, `--focus-ring-width`,
   `--focus-ring-offset` e `--overlay-bg`, usados onde antes havia valores fixos, sem
   alteração de aspeto. Verificação de contraste para anel de foco e texto sobre
   `surface-raised`.
6. **Componentes.** `TextField` e `SelectField` fundem o `aria-describedby` do chamador
   com a ajuda do campo, como `DecimalInput` já fazia. `ConfirmDialog` aceita `busy`, que
   desativa a confirmação e a tecla Escape.
7. **Organização.** Os componentes continuam em `apps/web/src/ui/`. Não se cria
   `packages/ui`: só há um consumidor de código (a própria aplicação) e a passagem exige
   primeiro desacoplar `ui/` de `lib/api` e `lib/amount`. Reavalia-se quando existir um
   segundo consumidor.

**Decisões sem recomendação escrita, tomadas nesta entrega e reversíveis:** D-A5 (ligação para
saltar conteúdo, entra), D-T1 e D-T2 (tokens sem uso, removidos e não aplicados). Se o proprietário
preferir outra opção, reverte-se num commit próprio.

## Fora desta decisão

- Migração das páginas para os componentes (lotes L5, L7, L8, L14 a L17 do plano 05).
  Fica para lotes próprios, uma página de cada vez.
- Addon de acessibilidade do Storybook (D-S3, lote S5). Exige aprovação própria.
- Build do Storybook no CI (D-S6, lote S7): **feito em 19/12/2026**, só quando o DS muda (ver ponto 1).
- Escala tipográfica completa e pesos 550/650 (D-T3). Exige revisão visual.
- Breakpoints de referência (D-T4). Alteram o layout.
- Ícones (D-T5). Mantêm-se sem ícones até decisão própria.

## Alternativas consideradas

### A — Pacote `packages/ui` já nesta entrega

Recusada agora. Não há segundo consumidor e a extração obriga a resolver primeiro a
dependência de `lib/api` e `lib/amount`. Pode ser reavaliada com o segundo consumidor.

### B — Storybook como aplicação separada (`apps/storybook`)

Recusada. Duplicaria configuração de Vite e de estilos sem benefício para uma só pessoa.

### C — Chromatic ou outro serviço de comparação visual

Recusada pelo mandato F-DS: sem alojamento externo.

### D — Preset completo do `jsx-a11y`

Recusado. Geraria ruído em código que hoje cumpre as regras escolhidas. Cada regra nova
entra com a sua razão.

## Consequências

- Uma dependência estrutural a mais em `apps/web` (Storybook) e uma na raiz
  (`eslint-plugin-jsx-a11y`). Ambas com versão fixa.
- As histórias acompanham `ui/`. Se o design system mudar (ADR-0003), as histórias mudam com ele.
- Limitação aceite: o foco preso no `ConfirmDialog` é nativo do `<dialog>`, e o jsdom não
  implementa `showModal`. Fica por verificar no browser, com o percurso E2E.
