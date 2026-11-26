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
| `Field`, `TextField`, `SelectField`, `MoneyField` | rótulo ligado ao campo, ajuda e um único padrão de montante |
| `FormCard` | formulário com título, ajuda, erro, guardar e cancelar |
| `Alert`, `ErrorAlert`, `problemMessage` | mensagens anunciadas por leitores de ecrã |
| `Loading`, `EmptyState`, `QueryState` | carregamento, vazio e erro iguais em todo o lado |
| `StatCard` | um número com rótulo |
| `DataTable` | tabela que em telemóvel passa a lista, sem esconder colunas |
| `ConfirmDialog` | confirmação em `<dialog>` nativo, no lugar de `window.confirm` |
| `NavMenu` | navegação agrupada, com botão de menu em ecrãs estreitos |

Migração: incremental, uma página de cada vez. Storybook não está instalado
(dependência por aprovar).
