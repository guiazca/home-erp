# Design tokens — inventário, problemas e proposta

**Medido a:** 06/12/2026, sobre `origin/main` (`242ac6d`), sem alterar código.
**Plano mestre:** [16-biblioteca-componentes-storybook.md](16-biblioteca-componentes-storybook.md).
**Inventário de componentes:** [13-design-system-proposta.md](13-design-system-proposta.md).

Este documento separa o que existe (secção 1) do que se propõe (secções 3 a 5).
Nada aqui está implementado. Medições feitas por pesquisa de texto sobre
`apps/web/src`; não se abriu a aplicação.

## 1. Estado atual

Fonte única: `apps/web/src/styles.css`.

| Categoria | Definido | Uso medido | Nota |
| --- | --- | --- | --- |
| Primitivos `--slate-50` … `--slate-950` | 11 | Usados pelos semânticos. Uso direto nas páginas não medido | Devem ficar fora de componentes |
| Cor semântica | 20 tokens (`--color-bg`, `--color-surface*`, `--color-border*`, `--color-text*`, `--color-accent*`, `--color-positive*`, `--color-negative*`, `--color-warning*`, `--color-info*`) | Presentes em todo o CSS | Redefinidos no tema escuro |
| Espaçamento | `--space-1` … `--space-6`, `--space-8` (7) | Usados em `ui/` e no CSS | Não existe `--space-7` (hiato sem explicação) |
| Tipografia, família | `--font-sans`, `--font-mono` | `--font-mono`: 0 usos | Token morto |
| Tipografia, tamanho | `--text-xs` a `--text-2xl` (6) | 24 referências em `styles.css`; 0 nas páginas | Escala única, sem `line-height` |
| Pesos | Nenhum token | 500 (1×), 550 (1×), 600 (6×), 650 (3×), 700 (1×) | Valores 550 e 650 fora da escala |
| Altura de linha | Nenhum token | `1.5` (1×) | Sem token |
| Raio | `--radius-sm` (4px), `--radius-md` (8px), `--radius-lg` (12px) | sm: 6×; md: 2×; lg: 2× | Só em `styles.css` |
| Sombra | `--shadow-sm`, `--shadow-md` | **0 usos** | Declaradas e não usadas |
| Foco | Sem token. `:focus-visible` com contorno de 2px em `--color-accent` e desfasamento de 2px | 1 regra | Valores fixos na regra |
| Breakpoints | Nenhum token | 5 valores distintos: 380, 600, 700, 820 e 1200 px | Sem nomes; 600 e 700 quase iguais |
| Iconografia | Nenhum | Sem biblioteca de ícones. Um único `<svg>`, o símbolo da marca em `BrandLogo` (desde 20/12) | Ver P10 |

**Tema.** O tema escuro é automático: `@media (prefers-color-scheme: dark)` com
`:root:not([data-theme='light'])`. Não existe seletor `[data-theme='dark']`,
portanto o utilizador não pode forçar o escuro com o sistema em claro.

**Valores fixos fora dos tokens (medidos):**

- `styles.css:443` — `--color-surface-muted` referenciado, nunca definido; o
  valor de recurso é `#fff7e0`.
- `styles.css:444` — `--color-warning` com recurso `#8a5a00`, diferente do valor
  real do token (`#9a6700`).
- `styles.css:502` — sobreposição `rgb(2 6 23 / 0.55)`, sem token.
- `pages/BudgetPage.tsx:147` — `var(--color-border, #888)` em `style` inline.

**Estilos inline.** 227 ocorrências de `style={{` em `apps/web/src/pages`. O
inventário de 26/11 registou 182; a diferença não foi analisada.

**Contraste.** `ui/contrast.test.ts` verifica 18 pares de texto sobre fundo, em
dois temas (36 verificações, mínimo 4,5:1). Não cobre bordas, anel de foco,
texto sobre `surface-raised` nem componentes não textuais (critério 1.4.11, 3:1).

## 2. Problemas

| ID | Problema | Impacto |
| --- | --- | --- |
| P1 | Tokens declarados e não usados: `--shadow-sm`, `--shadow-md`, `--font-mono` | Ruído; sugerem um sistema que não existe |
| P2 | Token usado e não definido: `--color-surface-muted` | Só funciona pelo recurso |
| P3 | Recursos fixos em `var(--x, #valor)` | Escondem tokens em falta; `#8a5a00` diverge de `#9a6700` |
| P4 | Pesos 550 e 650 fora da escala | Aparência inconsistente sem razão documentada |
| P5 | Cinco breakpoints sem nome | Qualquer ecrã novo escolhe um valor ao acaso |
| P6 | 227 estilos inline, sobretudo margens | Mudar espaçamento obriga a tocar em páginas |
| P7 | Contraste testado só para texto | Bordas, foco e estados podem falhar sem aviso |
| P8 | Tema escuro só automático | Sem forma de forçar o escuro ou o claro |
| P9 | Sem tokens para altura de linha, anel de foco, sobreposição, largura máxima de conteúdo, espessura de borda | Valores repetidos ou fixos |
| P10 | Sem biblioteca de ícones (um `<svg>` de marca, desde 20/12) | Sem decisão; qualquer ícone novo traria dependência |

## 3. Organização dos tokens

Três camadas, só para documentação e nomes; não há implementação nesta fase.

1. **Primitivos** (`--slate-*`): só dentro da folha de tokens. Nem componentes
   nem páginas os usam.
2. **Semânticos** (`--color-*`, `--space-*`, `--radius-*`, `--shadow-*`,
   `--text-*`, `--font-*`): o único nível que `ui/` e as páginas podem usar.
3. **Componentes**: consomem apenas semânticos, como já determina
   [`ui/README.md`](../../apps/web/src/ui/README.md).

**Localização.** Manter a folha em `apps/web/src/styles.css`. Não há hoje um
segundo consumidor de código fora de `apps/web`: um Storybook dentro do mesmo
pacote usaria os mesmos estilos sem os exportar. Extrair para `packages/ui` só
faz sentido com um consumidor real, conforme a regra da proposta 13.

## 4. Propostas concretas

Os nomes são propostas. Cada alteração é um lote da secção 5.

| Token | Proposta | Resolve |
| --- | --- | --- |
| `--shadow-sm`, `--shadow-md` | **Decisão D-T1:** aplicar a cartões e ao diálogo, ou remover | P1 |
| `--font-mono` | **Decisão D-T2:** usar em valores técnicos (versões, tamanhos de cópia de segurança), ou remover | P1 |
| `--color-surface-muted` | Definir com valor próprio ou remover a referência | P2 |
| Recursos `var(--x, #…)` | Remover; um token em falta deve falhar à vista, não em silêncio | P3 |
| `--font-weight-medium` 500, `--font-weight-semibold` 600, `--font-weight-bold` 700 | Normalizar 550 e 650 **depois** de revisão visual (**D-T3**) | P4 |
| `--leading-normal: 1.5` | Acrescentar | P9 |
| `--focus-ring-width`, `--focus-ring-offset` | Acrescentar, com `--color-accent` como cor | P9 |
| `--overlay-bg` | Acrescentar com o valor de `styles.css:502` | P9 |
| Breakpoints | Documentar três pontos, por exemplo 380, 600 e 820 px, e rever 700 e 1200 px (**D-T4**). Propriedades CSS não funcionam em `@media`, por isso é documentação e comentário, não variável | P5 |
| Seletor manual de tema | Acrescentar `:root[data-theme='dark']` como espelho do automático. Um botão de tema é funcionalidade nova e fica no backlog durante o congelamento (**D-T6**) | P8 |
| Contraste | Ampliar `contrast.test.ts` a bordas (3:1), anel de foco e `surface-raised` | P7 |
| Iconografia | Manter sem ícones até à 1.0.0 (**D-T5**). Qualquer biblioteca é dependência estrutural: aprovação prévia | P10 |

## 5. Lotes propostos

Um lote por PR. Nenhum iniciado. A classificação de risco é provisória: qualquer
alteração visual precisa de prova antes e depois (secção 3.5 do
[Engineering Standard](../engineering/01-engineering-standard.md)), e a
confirmação do nível de risco é do revisor.

| Lote | Conteúdo | Ficheiros prováveis | Depende de | Risco provisório |
| --- | --- | --- | --- | --- |
| T1 | Remover ou definir tokens mortos e em falta; eliminar recursos fixos | `styles.css`, `BudgetPage.tsx` | D-T1, D-T2 | R2 |
| T2 | Escala de pesos e altura de linha | `styles.css` | D-T3 e revisão visual | R2 |
| T3 | Testes de contraste para bordas, foco e `surface-raised` (só testes, se os valores atuais passarem) | `ui/contrast.test.ts` | — | R0 a R1 |
| T4 | Breakpoints documentados e uniformizados | `styles.css` | D-T4 | R2 |
| T5 | Tokens de foco e sobreposição | `styles.css`, `ui/index.tsx` | T1 | R2 |
| T6 | Seletor `[data-theme='dark']` | `styles.css` | D-T6 | R2 |
| T7 | Estilos inline de margens para classes, uma página por PR | `pages/*.tsx` | T1, T2 | R2 por página |

T3 é o único lote que pode começar sem decisão do proprietário, por só acrescentar
verificações.

## 6. Decisões pendentes do proprietário

- **D-T1:** sombras: usar ou remover.
- **D-T2:** `--font-mono`: usar ou remover.
- **D-T3:** aceitar a normalização dos pesos 550 e 650 após revisão visual.
- **D-T4:** confirmar os breakpoints de referência.
- **D-T5:** iconografia: manter sem ícones até à 1.0.0, ou aprovar uma biblioteca.
- **D-T6:** aceitar apenas o seletor CSS manual, sem botão de tema.

## 6a. Decisões tomadas em 19/12/2026

Por pedido do proprietário, com [ADR-0043](../decisions/ADR-0043-design-system-storybook-e-acessibilidade.md):

- **D-T1 e D-T2:** `--shadow-sm`, `--shadow-md` e `--font-mono` removidos (sem uso).
- **D-T3:** por fazer (exige revisão visual).
- **D-T4:** por fazer (alteraria o layout).
- **D-T5:** sem ícones.
- **D-T6:** feito com `color-scheme` e `light-dark()` (ADR-0040), sem botão de tema. A versão anterior, com espelho duplicado, foi removida.
- **Pendente:** pesos 550 e 650 (D-T3) e breakpoints (D-T4) continuam por normalizar, porque mudam o aspeto e precisam de revisão nas páginas.
- `--leading-normal`, `--focus-ring-width`, `--focus-ring-offset` e `--overlay-bg` acrescentados.

## 7. Limitações desta versão

- Medições por pesquisa de texto sobre o código, não sobre ecrãs renderizados.
- Não se mediu o uso de primitivos nas páginas nem a intenção visual dos pesos 550 e 650.
- Não se avaliou contraste além dos 36 testes existentes, nem leitura por leitor de ecrã.
- O aumento de estilos inline entre 26/11 e 06/12 (182 para 227) não foi explicado.
- Sem alterações ao código, às dependências ou à configuração.
