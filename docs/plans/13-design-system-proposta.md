# Design System — auditoria e proposta

**Estado:** base implementada a 26/11/2026 em `apps/web/src/ui/`
([extensão E3](00-roadmap-gates.md#extensões-limitadas-de-26112026),
[README](../../apps/web/src/ui/README.md)): botões, campos, campo monetário,
formulário, alertas, estados, cartão de valor, tabela responsiva, diálogo de
confirmação e navegação agrupada, sem dependências novas. **Storybook continua
por aprovar; `packages/ui` não criado.** O inventário abaixo é anterior.

**Continuação (06/12/2026):** tokens em [17](17-tokens-de-design.md); plano geral em
[16](16-biblioteca-componentes-storybook.md).

**Migração por fazer:** os ecrãs anteriores ainda usam marcação própria,
incluindo blocos de erro duplicados. Já não há `window.confirm` (26/11/2026).

**Verificação:** contraste dos tokens (36 pares, `ui/contrast.test.ts`) e do texto
desenhado, teclado e nomes acessíveis nos [percursos de browser](../../scripts/e2e/README.md).
Leitor de ecrã não avaliado.

**Inventário complementar (05/12/2026):** [docs/design-system](../design-system/README.md).

## 1. Inventário (26/11/2026)

| Item | Medido |
| --- | --- |
| Folha única `apps/web/src/styles.css` | 69 tokens semânticos, tema claro e escuro por `prefers-color-scheme` |
| Classes partilhadas | button, badge (4 tons), card, field, form-row, table-wrap, alert (erro, aviso), empty, stack, row, spread |
| `style={{…}}` nas páginas | 182 ocorrências, sobretudo margens |
| Bloco de erro da API | 37 blocos; função equivalente repetida em várias páginas |
| Estado «A carregar…» | 23 cópias, sem componente |
| Padrão de montante | 3 variantes de `pattern` repetidas à mão em campos |
| Confirmações destrutivas | 8 `window.confirm`/`window.prompt` |
| Componentes partilhados | `StatusBadge` |
| Token usado e não definido | `--color-surface-muted` (só como alternativa) |
| Navegação | lista plana com 18 entradas; em telemóvel, faixa horizontal sem indicação de que há mais |

Verificado no browser a 1280 px e 390 px nas 19 páginas: sem exceções, sem scroll
horizontal da página, todos os campos com nome acessível. **Não** foram verificados
contraste, navegação só por teclado nem leitor de ecrã.

## 2. Proposta

**Primeiro, componentes em `apps/web/src/ui/`, sem dependências novas.** Só passar a
`packages/ui` quando houver um segundo consumidor (regra do projeto: sem abstrações
para um único caso). O Storybook é uma dependência estrutural: pede aprovação.

| Ordem | Componente | Resolve |
| --- | --- | --- |
| 1 | `ErrorAlert` + `useProblemMessage` | 37 blocos; garante `role="alert"` |
| 2 | `Loading`, `EmptyState`, `QueryState` | loading, vazio, erro e sucesso iguais em todo o lado |
| 3 | `Field`, `MoneyInput`, `MoneyText` | um só padrão de montante (sinal opcional explícito); moeda sempre visível; nunca cálculo no cliente |
| 4 | `FormCard` | título, ajuda, erro, submeter/cancelar |
| 5 | `ConfirmDialog` (`<dialog>` nativo) | substitui `window.confirm/prompt` |
| 6 | `DataTable` responsiva | coluna principal (nome + valor) sempre visível em telemóvel |

Os cartões alimentação e os contratos, escritos hoje, já têm versões locais de
`ErrorAlert`, `Field` e `MoneyInput`: são os primeiros candidatos a extrair.

**Tokens:** manter os atuais; acrescentar escala tipográfica e de espaço completa e
substituir os `style={{…}}` de margens por utilitários, uma página por PR.

**Navegação modular:** agrupar por tarefa — *Dia a dia* (Dashboard, Atenção,
Transações, Importar, Conciliar), *Dinheiro* (Contas, Cartões, Alimentação,
Investimentos), *Compromissos* (Recorrências, Serviços, Contratos, Orçamento),
*Análise* (Relatórios), *Configuração* (Regras, Câmbio, Backup, Utilizadores). Em
telemóvel, botão de menu.

## 3. Risco, migração e critérios

Um componente por PR, sem alterar aspeto nem textos; testes de interação e
verificação no browser antes e depois. Rollback: reverter o PR. Storybook (depois):
aceitar apenas com build local, sem alojamento externo (mandato F-DS).

## 4. Decisões do proprietário

1. Autorizar os componentes 1–4 sem dependências novas (a #5 só autoriza planeamento).
2. Aprovar Storybook como dependência, e quando.
3. Aprovar o agrupamento da navegação.
