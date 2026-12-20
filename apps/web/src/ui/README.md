# Componentes reutilizáveis (`ui/`)

Base mínima, sem dependências novas, extraída do que a aplicação já usa. Os
estilos vivem em `../styles.css` com tokens semânticos: um componente nunca fixa
cores. Regras:

- Só entra um componente com pelo menos dois usos reais.
- Sem regras de negócio nem cálculo de dinheiro; os montantes são strings.
- Nome acessível obrigatório (`label` nos campos, `title` nos diálogos).
- Cada componente tem teste de comportamento em `ui.test.tsx`.

| Componente | Para quê |
| --- | --- |
| `Button` | `primary` (omissão), `secondary`, `danger`; estado `busy` |
| `TextField`, `SelectField`, `DecimalInput` | campos com ajuda; descrição do chamador somada à ajuda, nunca substituída |
| `DateField`, `Checkbox` | data nativa (valor ISO); caixa de seleção com etiqueta ao lado |
| `Field`, `TextField`, `SelectField`, `MoneyField` | rótulo ligado ao campo, ajuda e um único padrão de montante |
| `FormCard` | formulário com título, ajuda, erro, guardar e cancelar; `actions` acrescenta ações extra no fim da linha de botões |
| `useFieldIds` | ids de campo e de ajuda para controlos que não passam por `Field`, ligados da mesma forma |
| `Alert`, `ErrorAlert`, `problemMessage` | mensagens anunciadas por leitores de ecrã |
| `Loading`, `EmptyState`, `QueryState` | carregamento, vazio e erro iguais em todo o lado |
| `StatCard` | um número com rótulo |
| `Badge` | estado curto (pago, em atraso) com tom; o texto diz o estado |
| `DataTable` | tabela que em telemóvel passa a lista, sem esconder colunas |
| `ConfirmDialog` | confirmação em `<dialog>` nativo, no lugar de `window.confirm`; `busy` desativa a confirmação |
| `NavMenu` | navegação agrupada, com botão de menu em ecrãs estreitos |

Migração: incremental, uma página de cada vez.

Catálogo: `pnpm --filter @home-erp/web storybook` (local, porta 6006). Histórias em
`stories/`, com dados sintéticos e um seletor de tema. Decisões em
[ADR-0039](../../../../docs/decisions/ADR-0039-design-system-storybook-e-acessibilidade.md).
Ficam sem história: `DataTable` e `NavMenu` (ver a secção de acessibilidade do ADR).

## Tokens usados por cada componente

Referência para mudar o aspeto sem procurar no CSS. Os tokens estão definidos em
[`../styles.css`](../styles.css). Lista escrita à mão a partir das regras CSS de cada
classe; o teste [`tokens-componentes.test.ts`](tokens-componentes.test.ts) confirma que
cada token listado existe no CSS. Não prova que a lista esteja completa: se uma regra
mudar, a tabela muda no mesmo commit.

| Componente | Tokens |
| --- | --- |
| `Button` | `--text-sm` `--space-2` `--space-4` `--radius-sm` `--color-accent` `--color-accent-hover` `--color-text-inverse` `--color-surface` `--color-text` `--color-border-strong` `--color-surface-sunken` `--color-negative` `--focus-ring-width` `--focus-ring-offset` |
| `TextField`, `DateField`, `SelectField`, `MoneyField`, `DecimalInput`, `Field` | `--space-1` `--space-3` `--space-6` `--text-xs` `--text-sm` `--color-text-muted` `--color-field-border` `--color-surface` `--color-text` `--radius-sm` `--color-negative` `--focus-ring-width` `--focus-ring-offset` |
| `Checkbox` | `--space-2` `--space-3` `--text-sm` `--color-text` `--color-text-muted` |
| `FormCard` | `--color-surface` `--color-border` `--radius-md` `--space-4` `--space-3` `--space-2` |
| `ConfirmDialog` | `--color-border-strong` `--color-surface` `--color-text` `--radius-lg` `--space-5` `--space-2` `--overlay-bg` |
| `Alert`, `ErrorAlert`, `StaleDataAlert` | `--space-3` `--space-4` `--radius-sm` `--text-sm` `--color-negative-subtle` `--color-negative` `--color-info-subtle` `--color-info` `--color-warning-subtle` `--color-warning` |
| `Loading`, `EmptyState` | `--space-4` `--space-8` `--text-sm` `--text-xs` `--color-text-muted` `--color-surface` `--color-border` `--radius-md` |
| `QueryState`, `problemMessage` | Sem tokens próprios: compõem `Alert`, `ErrorAlert`, `Loading` e `StaleDataAlert` |
| `StatCard` | `--color-surface` `--color-border` `--radius-md` `--space-4` `--space-1` `--text-xs` `--text-xl` `--color-text-muted` `--color-positive` `--color-negative` |
| `Badge` | `--space-1` `--space-2` `--text-xs` `--color-surface-sunken` `--color-text-muted` `--color-positive-subtle` `--color-positive` `--color-negative-subtle` `--color-negative` `--color-warning-subtle` `--color-warning` `--color-info-subtle` `--color-info` |
| `DataTable` | `--text-sm` `--color-border` `--space-2` `--space-3` `--space-1` `--text-xs` `--color-text-muted` |
| `NavMenu` | `--space-1` `--space-2` `--space-3` `--space-4` `--radius-sm` `--color-text` `--text-sm` `--text-xs` `--color-surface-sunken` `--color-accent-subtle` `--color-accent` `--color-text-muted` |
