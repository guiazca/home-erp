# Componentes reutilizáveis (`ui/`)

Base mínima, sem dependências novas, extraída do que a aplicação já usa. Os
estilos vivem em `../styles.css` com tokens semânticos: um componente nunca fixa
cores. Regras:

- Só entra um componente com pelo menos dois usos reais.
- Sem regras de negócio nem cálculo de dinheiro; os montantes são strings.
- Nome acessível obrigatório (`label` nos campos, `title` nos diálogos).
- Cada componente tem teste de comportamento em `ui.test.tsx`.

| Componente                                              | Para quê                                                                                                                                                                                                                       |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Button`                                                | `primary` (omissão), `secondary`, `danger`; estado `busy`                                                                                                                                                                      |
| `Input`, `Select`                                       | primitivas sem rótulo nem regra de negócio; `invalid` marca `aria-invalid`; base de todos os campos                                                                                                                            |
| `Badge`                                                 | palavra curta de estado (pago, atrasado, arquivado) com o seu tom; o texto transmite o sentido                                                                                                                                 |
| `Field`                                                 | rótulo ligado ao controlo e ajuda; usado por `TextField`, `SelectField` e `MoneyField`                                                                                                                                         |
| `TextField`, `SelectField`                              | `Field` + `Input`/`Select`; descrição do chamador somada à ajuda, nunca substituída                                                                                                                                            |
| `DateField`                                             | `TextField` com `type="date"`                                                                                                                                                                                                  |
| `Checkbox`                                              | caixa de seleção com rótulo ligado ao controlo                                                                                                                                                                                 |
| `DecimalInput`                                          | `Input` + regra de montante (`rule`); sem rótulo, para usos dentro de outro campo                                                                                                                                              |
| `MoneyField`                                            | `Field` + `DecimalInput` com a moeda e o sinal; o padrão de montante com rótulo                                                                                                                                                |
| `FormCard`                                              | formulário com título, ajuda, erro, guardar e cancelar                                                                                                                                                                         |
| `Alert`, `ErrorAlert`, `problemMessage`                 | mensagens anunciadas por leitores de ecrã                                                                                                                                                                                      |
| `Loading`, `EmptyState`, `QueryState`                   | carregamento, vazio e erro iguais em todo o lado                                                                                                                                                                               |
| `StaleDataAlert`                                        | aviso de dados em cache desatualizados quando a atualização falhou (#135)                                                                                                                                                      |
| `StatCard`                                              | um número com rótulo                                                                                                                                                                                                           |
| `DataTable`                                             | tabela que em telemóvel passa a lista, sem esconder colunas                                                                                                                                                                    |
| `ConfirmDialog`                                         | confirmação em `<dialog>` nativo, no lugar de `window.confirm`; `busy` desativa a confirmação                                                                                                                                  |
| `UnsavedChangesGuard`, `useIsDirty`, `useSavedBaseline` | aviso antes de sair com alterações por guardar; `useIsDirty` compara os valores atuais com os da primeira renderização; `useSavedBaseline` devolve também `markSaved`, para um formulário que continua aberto depois de gravar |
| `useFocusOnOpen`                                        | move o foco para o alvo quando um painel abre                                                                                                                                                                                  |
| `NavMenu`                                               | navegação agrupada, com botão de menu em ecrãs estreitos                                                                                                                                                                       |

Migração: incremental, uma página de cada vez.

Estrutura de pastas (uma pasta por camada; `index.tsx` é o barrel, e a aplicação importa sempre de `ui`):

- `primitives/`: sem regra nem rótulo (`Button`, `Alert`, `Input`, `Select`, `Field`).
- `feedback/`: estados e mensagens (`Loading`, `EmptyState`, `messages`, `QueryState`), sobre primitivos.
- `fields/`: campos com rótulo e ajuda, construídos sobre `Field` (`TextField`, `SelectField`, `DecimalInput`, `MoneyField`).
- `patterns/`: blocos de ecrã (`StatCard`, `FormCard`, `ConfirmDialog`).
- `NavMenu.tsx` e `DataTable.tsx` ficam na raiz por serem componentes de página inteira.

Uma camada só importa das camadas abaixo dela: primitivos não importam nada da `ui/`.

Catálogo: `pnpm --filter @home-erp/web storybook` (local, porta 6006). Histórias em
`stories/`, em pastas com o nome da camada (`primitivos/`, `feedback/`, `campos/`,
`padroes/`), com títulos `Primitivos/…`, `Feedback/…`, `Campos/…` e `Padrões/…`,
com dados sintéticos e um seletor de tema. Decisões em
[ADR-0043](../../../../docs/decisions/ADR-0043-design-system-storybook-e-acessibilidade.md).
Todos os componentes têm história e página de documentação (`tags: ['autodocs']`). `DataTable` e `NavMenu` entraram depois de revisão da decisão D-S7 (ver ADR-0043, atualização de 19/12/2026).
