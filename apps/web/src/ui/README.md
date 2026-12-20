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
