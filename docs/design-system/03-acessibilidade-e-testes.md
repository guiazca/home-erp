# Acessibilidade e testes dos componentes — diagnóstico e proposta

**Estado (10/12/2026, atualizado 19/12/2026):** diagnóstico de 10/12. Em 19/12 foram
implementados: testes diretos dos componentes (A1), foco e contraste de anel (A3 sem bordas),
jsx-a11y (A5) e ligação para saltar conteúdo (A6). **Correção:** a fronteira dos campos já
cumpre 3:1 desde UI-012 (`--color-field-border`, `slate-500`); a medição de 1,48:1 da secção
2 refere-se ao token antigo `--color-border-strong`, que deixou de ser o contorno dos campos.
O teste de foco preso (A2) não pode correr no jsdom; fica para o browser.
**Base:** leitura de `origin/main` (`fe239c6`) em `apps/web/src/ui/`, `apps/web/src/styles.css`,
`apps/web/index.html`, `eslint.config.mjs` e nos ficheiros `*.test.*` de `apps/web/src`.

Este documento é a área 4 do [plano mestre](../plans/16-biblioteca-componentes-storybook.md)
e o aprofunda. Não repete a [proposta de 26/11](../plans/13-design-system-proposta.md) nem
o [inventário de tokens](../plans/17-tokens-de-design.md); usa os identificadores T e D-T
desse documento quando se sobrepõem.

---

## 1. Estado atual

### 1.1 O que já é testado

| Teste | O que prova | Limite |
| --- | --- | --- |
| `ui/ui.test.tsx` (7 blocos, jsdom + Testing Library) | Nome acessível de campos, diálogos e tabelas; `busy` em `Button`; `FormCard` sem duplo envio; `QueryState` com `role="status"` e `role="alert"`; `ConfirmDialog` com Escape; `NavMenu` com `aria-expanded` | Não cobre foco visual nem leitura por leitor de ecrã |
| `ui/contrast.test.ts` (18 pares de texto × 2 temas = 36 verificações) | Contraste de texto ≥ 4,5:1 (WCAG 2.1), lendo os tokens de `styles.css` | Só texto. Bordas, anel de foco e estados de componente não entram |
| 50 ficheiros `*.test.*` em `apps/web/src` | Comportamento das páginas, incluindo estados de erro, vazio e carregamento | Só dois mencionam foco de forma explícita: `import-focus.test.tsx` e `RefundPanel.test.tsx` |

Os componentes exportados por `ui/index.tsx` são `Button`, `Alert`, `ErrorAlert`,
`Loading`, `EmptyState`, `QueryState`, `StatCard`, `Field`, `TextField`, `DecimalInput`,
`MoneyField`, `SelectField`, `FormCard`, `ConfirmDialog`, `DataTable`, `NavMenu` e a função
`problemMessage`. `ui.test.tsx` importa diretamente 9 destes nomes. Ficam sem importação
direta `Alert`, `Loading`, `EmptyState`, `StatCard`, `SelectField`, `DecimalInput` e
`problemMessage`. Alguns são exercitados por dentro de outros componentes (por exemplo
`Loading` e `EmptyState` através de `QueryState`); esse é um teste indireto e não prova o
componente isoladamente.

### 1.2 Semântica e ARIA em uso

Contagens por pesquisa de texto sobre `apps/web/src` (não sobre ecrãs renderizados):

| Atributo ou papel | Em `ui/` | Fora de `ui/` (páginas e raiz de `src`) |
| --- | --- | --- |
| `aria-label` | 2 | 53 |
| `role="alert"` | 0 | 45 |
| `role="status"` | 1 | 18 |
| `aria-expanded` | 4 | 11 |
| `aria-labelledby` / `aria-describedby` | 2 / 6 | 9 / 8 |
| `aria-invalid`, `aria-live`, `aria-pressed` | 1, 1, 0 | 3, 2, 2 |
| `tabIndex={-1}` (foco programático) | 0 | 5 |

O número de `role="alert"` fora de `ui/` é o sinal mais importante: há anúncios de erro
escritos diretamente nas páginas, em vez de `Alert` ou `ErrorAlert`. Se estes ficheiros
devem usar o componente é matéria do documento de padrões de componente, que ainda não
está em `main`; aqui fica apenas o facto.

### 1.3 Foco, idioma e movimento

- **Foco visível.** Existe uma regra global `:focus-visible` com contorno de 2 px em
  `var(--color-accent)` e desvio de 2 px (`styles.css`, por volta da linha 369). É
  consistente, mas o contorno não é testado.
- **Idioma.** `<html lang="pt-PT">` em `index.html`, linha 2.
- **Movimento.** `styles.css` não tem `transition` nem `animation`, e não há
  `prefers-reduced-motion`. Hoje não há movimento a respeitar. Qualquer animação futura
  exige essa regra no mesmo lote.
- **Saltar para o conteúdo.** Não existe ligação "saltar para o conteúdo" em
  `index.html` nem nos componentes (pesquisa sem distinção de maiúsculas em `apps/web`).
- **Foco programático.** Os passos do importador e o painel de reembolso recebem foco
  através de `tabIndex={-1}` no título ou na secção (`ImportPage.tsx`, `RefundPanel.tsx`).
  É um padrão existente e é o que `import-focus.test.tsx` verifica.

### 1.4 Diálogo de confirmação

`ConfirmDialog` usa o `<dialog>` nativo (`ui/index.tsx`, por volta das linhas 296–330):

- Abre com `showModal()` quando o método existe. Se não existir, usa `setAttribute('open')`.
  Esse ramo não prende o foco. Não se sabe ainda se o ambiente de testes (jsdom) implementa
  `showModal`; se não implementar, o teste atual não prova o foco preso.
- Devolve o foco ao elemento que abriu o diálogo, na limpeza do efeito.
- A tecla Escape passa por `onCancel`, com `preventDefault`, e cancela sem confirmar. Isto
  está testado.

### 1.5 Tabela em ecrã estreito

`DataTable` põe `scope="col"` nos cabeçalhos e `data-label` em cada `td`. Em ecrã estreito,
o CSS mostra o rótulo com `content: attr(data-label)` num pseudo-elemento
(`styles.css`, linhas 631 e 701). Os rótulos gerados por CSS não são lidos de forma uniforme
pelos leitores de ecrã. Não está verificado se o VoiceOver nem o NVDA os anunciam dentro
de cada célula. Esta é uma pergunta para o teste manual (D-A4), não uma conclusão.

### 1.6 Alvos de toque

Os campos de texto e de seleção têm `min-height: 2.25rem` (36 px) em `styles.css`,
linha 385. Os botões não foram medidos nesta execução. O projeto não declara a meta de
tamanho de alvo (ver D-A2).

### 1.7 Ferramentas de verificação

`eslint.config.mjs` usa `typescript-eslint` (`recommendedTypeChecked`), `eslint-plugin-react-hooks`
e regras de fronteira entre módulos. **Não usa `eslint-plugin-jsx-a11y`.** Não há
nenhuma verificação automática de atributos ARIA, de rótulos de formulário ou de texto
alternativo em JSX. O `lint` de `apps/web` corre com `--max-warnings 0`.

---

## 2. Medições de contraste não textual

O teste existente só cobre texto. Calculei os rácios dos tokens que definem bordas e
foco, com o mesmo método de `contrast.test.ts` (WCAG 2.1, luminância relativa), lendo
`styles.css` por script. **Não se executou a suite de testes; estes números são um cálculo
sobre os valores dos tokens.**

| Par | Claro | Escuro | Referência |
| --- | --- | --- | --- |
| `--color-border-strong` sobre `--color-surface` (fronteira de campos) | **1,48:1** | **1,72:1** | 3:1 (WCAG 2.1, 1.4.11) |
| `--color-border-strong` sobre `--color-bg` | 1,42:1 | 1,95:1 | 3:1 |
| `--color-border` sobre `--color-surface` (separadores) | 1,23:1 | 1,22:1 | Não exigido se não identificar componente |
| `--color-accent` sobre `--color-surface` (anel de foco) | 6,05:1 | 9,59:1 | 3:1 |

**Leitura.** O anel de foco passa com folga. A fronteira dos campos, que é a única
indicação visual do campo em `styles.css` (linha 380), fica abaixo de 3:1 nos dois temas.
Se o rótulo de texto for considerado suficiente para identificar o campo, a regra pode não
se aplicar; essa justificação não está escrita em lado nenhum e cabe ao proprietário (D-A3).

---

## 3. Lacunas

| Id | Lacuna | Evidência | Risco se não for tratada |
| --- | --- | --- | --- |
| A-L1 | Sem verificação automática de ARIA e rótulos em JSX | `eslint.config.mjs` sem `jsx-a11y` | Regressões de semântica passam sem aviso |
| A-L2 | Contraste não textual não é testado | `contrast.test.ts` só tem pares de texto | Fronteira de campos abaixo de 3:1 sem alarme |
| A-L3 | Seis componentes sem teste direto | Ver 1.1 | Alterações em `Alert`, `Loading`, `EmptyState`, `StatCard`, `SelectField` e `DecimalInput` só são vistas indiretamente |
| A-L4 | Foco preso no diálogo não está provado | Ramo sem `showModal` em `ConfirmDialog` | Foco pode sair do diálogo sem que a suite falhe |
| A-L5 | Rótulos das tabelas empilhadas não verificados | `data-label` com `::before` | Leitor de ecrã pode não anunciar a coluna |
| A-L6 | Sem ligação para saltar conteúdo | 1.3 | Utilizadores de teclado não têm atalho para o conteúdo principal |
| A-L7 | Erros anunciados diretamente nas páginas | 45 `role="alert"` fora de `ui/` | Mensagens de erro com formatos diferentes |
| A-L8 | Leitor de ecrã nunca avaliado | Não há teste manual registado | Não se pode declarar conformidade WCAG (Engineering Standard, verificação com leitor de ecrã) |
| A-L9 | Referência WCAG não decidida | Teste de contraste diz 2.1; o projeto não tem política escrita | Critérios de 2.2 (como alvos de 24 px) podem ficar por verificar |

---

## 4. Padrão de testes proposto

A distribuição segue o [Engineering Standard](../engineering/01-engineering-standard.md):
um critério fica na camada mais barata que o consegue provar. Browser só entra quando o
critério exige interação real, e leitor de ecrã só entra em verificação manual.

| Critério | Componente (jsdom) | Página | Browser | Leitor de ecrã |
| --- | --- | --- | --- | --- |
| Nome acessível de campos, diálogos e tabelas | Sim | — | — | — |
| Estados ARIA (`aria-invalid`, `aria-busy`, `aria-expanded`) | Sim, por componente | — | — | — |
| Anúncio de erro e de estado (`role="alert"` / `"status"`) | Sim | Parcial | — | Por verificar |
| Escape em diálogo | Sim | — | — | — |
| Foco preso e devolvido no diálogo | **Não provado** (A-L4) | Parcial | Necessário | Por verificar |
| Ordem de tabulação na navegação | — | — | Necessário | — |
| Contraste de texto | Sim (36 verificações) | — | — | — |
| Contraste de bordas e foco | **Não** (A-L2) | — | — | — |
| Rótulos em tabela empilhada | — | — | Necessário (layout estreito) | Necessário (A-L5) |

Regras de documentação para cada componente (a ficha completa pertence ao documento de
padrões):

- Indicar o papel, o nome acessível e os estados ARIA que o componente emite.
- Indicar o comportamento de teclado e de foco, incluindo para onde o foco vai depois de
  uma ação.
- Indicar qual dos testes acima o prova. Se não houver, escrevê-lo como lacuna, não como
  conformidade.

---

## 5. Decisões pendentes do proprietário

- **D-A1 — `eslint-plugin-jsx-a11y`.** Proposta: adicionar como dependência de desenvolvimento
  com um conjunto reduzido de regras de erro (texto alternativo, rótulo associado a
  controlo, papéis e propriedades ARIA válidos), à semelhança do que o próprio
  `eslint.config.mjs` diz sobre poucas regras com razão. Não está na lista de dependências
  estruturais do AGENTS.md, mas é uma dependência nova e precisa de aprovação expressa.
  Se aprovada, fica um ADR.
- **D-A2 — Referência WCAG.** Manter 2.1 AA (o que o teste usa) ou passar a 2.2 AA. A 2.2
  acrescenta alvos de 24 px (2.5.8) e foco não obscurecido (2.4.11). Recomendação: 2.2 AA,
  por ser o que os critérios atuais já exigem. A decisão é do proprietário.
- **D-A3 — Fronteira dos campos.** Duas opções: escurecer `--color-border-strong` até 3:1
  nos dois temas (alteração de token, R2, com prova antes e depois), ou escrever a
  justificação de que o rótulo de texto identifica o campo. Recomendação: a primeira,
  porque é pequena, reversível e não depende de interpretação.
- **D-A4 — Teste com leitor de ecrã.** A rotina diária não tem browser nem leitor de ecrã.
  O VoiceOver do Mac do proprietário permite verificar a tabela empilhada, o diálogo e a
  navegação. Proposta: o proprietário faz uma passagem com uma lista fixa de cinco
  verificações (formulário com erro, diálogo de confirmação, tabela em ecrã estreito,
  navegação em grupos, carregamento e vazio) e regista o resultado no documento.
- **D-A5 — Ligação para saltar conteúdo.** Não é uma funcionalidade, mas é um elemento
  visível novo. O proprietário decide se entra.

---

## 6. Lotes propostos

Um lote por PR. Os riscos seguem a classificação do [inventário de tokens](../plans/17-tokens-de-design.md):
R0 só acrescenta testes; R1 altera rótulos ou ARIA sem mudar o aspeto; R2 muda aspeto e
precisa de prova antes e depois. Nenhum lote está iniciado.

| Lote | Conteúdo | Risco | Depende de | Pode começar sem decisão? |
| --- | --- | --- | --- | --- |
| A1 | Testes diretos para `Alert`, `Loading`, `EmptyState`, `StatCard`, `SelectField`, `DecimalInput` (A-L3) | R0 | — | Sim |
| A2 | Teste de foco preso no diálogo, se o jsdom o permitir; caso contrário, registo para o browser (A-L4) | R0 | Confirmar `showModal` no jsdom | Sim |
| A3 | Testes de contraste não textual para bordas e anel de foco (A-L2). Coincide com o lote T3 do inventário | R0 | — | Sim, se só acrescentar testes; a correção do token é outro lote |
| A4 | Ajuste do token `--color-border-strong`, se D-A3 for aceite | R2 | D-A3 e prova visual | Não |
| A5 | `eslint-plugin-jsx-a11y` com conjunto reduzido (A-L1) | R1 | D-A1 | Não |
| A6 | Ligação para saltar conteúdo (A-L6) | R1 | D-A5 | Não |
| A7 | Texto alternativo para rótulos de tabela empilhada, com `aria-hidden` no pseudo-elemento e texto visível fora dele (A-L5) | R2 | Resultado de D-A4 | Não |
| A8 | Migração de `role="alert"` das páginas para `Alert` ou `ErrorAlert`, uma página por PR (A-L7) | R2 por página | Documento de padrões; T7 do inventário | Não |

A1 e A3 são os únicos lotes que podem começar sem decisão, por só acrescentarem
verificações. Não se criam testes nem ficheiros nesta execução.

---

## 7. Limitações desta versão

- Medições por pesquisa de texto e leitura de ficheiros. Não se viu nenhum ecrã renderizado.
- Não se executou a suite de testes nem o lint. Os 36 testes de contraste de texto citados
  são os que existem no código; não foram corridos aqui.
- Os rácios da secção 2 são um cálculo sobre tokens, não uma medição de pixels no ecrã.
- Não se avaliou leitura por leitor de ecrã, nem foco em browser, nem alvos de botões.
- Não se declara conformidade WCAG. Isso exige verificação manual (A-L8).

---

## 8. Continuidade

Planeamento do Storybook feito a 14/12/2026 ([04](04-planeamento-storybook.md)); os
lotes A1 a A8 deste documento são pré-requisito de parte dele (addon de acessibilidade
e *stories* de `DataTable` e `NavMenu`). Próxima execução: plano de implementação
consolidado (área 6). Ao iniciar, ler primeiro o [plano mestre](../plans/16-biblioteca-componentes-storybook.md)
e este documento. Não repetir as medições da secção 1 sem uma razão: o código mudou se o
histórico de `main` mostrar commits em `apps/web/src/ui/` ou em `styles.css`.
