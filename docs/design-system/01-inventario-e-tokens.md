# Inventário de componentes, estilos e tokens

**Data da medição:** 05/12/2026, sobre a `main` em `242ac6d`.
**Âmbito:** `apps/web/src/` (`styles.css`, `ui/`, `pages/`, `lib/`). Não inclui a API.
**Natureza:** estado atual. As propostas estão na secção 4 e são separadas do que foi medido.
**Continuidade:** este é um inventário complementar. O [plano mestre 16](../plans/16-biblioteca-componentes-storybook.md) e o [documento 17](../plans/17-tokens-de-design.md) são as referências para a fila e os identificadores de lotes e decisões. Os T1–T6 desta medição são propostas locais, não uma segunda fila. As 227 ocorrências em páginas (documento 17) e 231 em `src` têm âmbitos diferentes; não são contagens diretamente comparáveis. As divergências de contagem e de cobertura devem ser verificadas antes de implementação.

Este documento atualiza o inventário de 26/11/2026 da
[proposta de design system](../plans/13-design-system-proposta.md), que ficou
desatualizado depois da implementação em `apps/web/src/ui/`. Os números antigos não
se comparam diretamente: o âmbito da contagem mudou (ver secção 1.1).

Método: pesquisas `grep` sobre o código de produção (`*.tsx`, `styles.css`), sem
contar ficheiros de teste, salvo indicação. Os valores são reproduzíveis com os
mesmos padrões e devem ser recontados antes de qualquer decisão numérica.

---

## 1. Estado atual

### 1.1 Números medidos

| Medida | 26/11/2026 (auditoria) | 05/12/2026 (esta medição) | Nota |
| --- | --- | --- | --- |
| `style={{…}}` | 182 (só páginas) | 231 em `apps/web/src`, 31 ficheiros de `pages/` | Âmbito alargado; `ui/` incluído |
| Estado «A carregar…» | 23 cópias | 18 ocorrências | Algumas podem ser o valor por omissão de `Loading` |
| `role="alert"` | — | 42 ocorrências | Inclui blocos de erro fora de `ui/` |
| `window.confirm` / `window.prompt` | 8 | 0 | Migração concluída |
| Blocos de erro da API | 37 | ver `role="alert"` | Medida por padrão diferente; não comparável |
| Campo de montante local | 3 variantes | 1 definição local (`BenefitCardsPage.tsx`, `MoneyInput`) | A proposta indicava também cópias em contratos; não reconfirmadas |
| Ícones ou SVG em componentes | — | 0 | Pesquisa por `<svg` e `icon` |
| Storybook ou `packages/ui` | — | não existem | Ver [roteiro](README.md) |
| Testes dos componentes `ui/` | — | `ui.test.tsx` e `contrast.test.ts` | Contraste de 36 pares, nos dois temas |

Os tokens de `:root` contados à mão em `styles.css` (linhas 13–73) somam 51
declarações. A auditoria de 26/11 indicava 69 «tokens semânticos». Não consegui
reconciliar os dois números: a contagem de 26/11 pode ter incluído variáveis
dos temas ou de outro âmbito. Até haver uma contagem reprodutível, não se usa
nenhum dos dois como meta.

### 1.2 Componentes partilhados (`apps/web/src/ui/index.tsx`)

Há 17 símbolos de valor exportados por `ui/index.tsx`, além de `NavGroup` e
`Column`, que são tipos.

| Grupo | Símbolos | Uso |
| --- | --- | --- |
| Ações | `Button` (`primary`, `secondary`, `danger`; estado `busy`) | Transversal |
| Campos | `Field`, `TextField`, `SelectField`, `DecimalInput`, `MoneyField` | Transversal |
| Formulários | `FormCard` | Transversal |
| Mensagens | `Alert`, `ErrorAlert`, `problemMessage` | Transversal |
| Estados | `Loading`, `EmptyState`, `QueryState` | Transversal |
| Dados | `StatCard`, `DataTable` | Transversal |
| Diálogo | `ConfirmDialog` (`<dialog>` nativo) | Transversal |
| Navegação | `NavMenu` | Aplicação |

Fora de `ui/` existem `lib/StatusBadge.tsx` (badge de estado) e, em
`pages/BenefitCardsPage.tsx`, componentes locais `Field` e `MoneyInput`
(linhas 86 e 95). Estes dois locais são a duplicação a resolver primeiro.

### 1.3 Regras já escritas

O [README de `ui/`](../../apps/web/src/ui/README.md) define quatro regras, que
continuam válidas:

1. Só entra um componente com pelo menos dois usos reais.
2. Sem regras de negócio nem cálculo de dinheiro; montantes são strings.
3. Nome acessível obrigatório (`label` em campos, `title` em diálogos).
4. Cada componente tem teste de comportamento em `ui.test.tsx`.

A regra 1 é a que mais pesa na migração: `StatCard`, por exemplo, tem de provar
dois usos antes de se manter exportado.

---

## 2. Tokens de design

Todos os tokens estão em `apps/web/src/styles.css`, no bloco `:root` (linhas
13–73) e no bloco de tema escuro (linha 77).

### 2.1 Cores

**Paleta base (slate, 11 degraus):** `--slate-50` a `--slate-950`. Só é usada
pelos tokens semânticos; os componentes não a referenciam diretamente.

**Tokens semânticos (20 no tema claro):**

| Grupo | Tokens | Tema escuro |
| --- | --- | --- |
| Fundo e superfícies | `--color-bg`, `--color-surface`, `--color-surface-raised`, `--color-surface-sunken` | Redefinidos |
| Bordas | `--color-border`, `--color-border-strong` | Redefinidos |
| Texto | `--color-text`, `--color-text-muted`, `--color-text-inverse` | Redefinidos |
| Destaque | `--color-accent`, `--color-accent-hover`, `--color-accent-subtle` | Redefinidos |
| Estados financeiros | `--color-positive` e `-subtle`; `--color-negative` e `-subtle` | Redefinidos |
| Avisos e informação | `--color-warning` e `-subtle`; `--color-info` e `-subtle` | Redefinidos |

Observações medidas:

- **Tema escuro sem seletor manual.** Só existe `:root:not([data-theme='light'])`
  sob `prefers-color-scheme: dark`. Não há `[data-theme='dark']`, nem interruptor
  na aplicação. Quem quer o tema claro com o sistema escuro não tem como o pedir.
- **Valores literais no tema escuro.** `--color-surface-sunken` (`#0b1220`),
  `--color-accent` (`#2dd4bf`), `--color-positive`, `--color-negative`,
  `--color-warning` e `--color-info` são hexadecimais, não referências à escala
  slate. Não é um defeito, mas dificulta alterar a paleta de forma coerente.
- **Token referido e não definido.** `--color-surface-muted` aparece só como
  alternativa em `styles.css:443`, dentro de `var(--color-warning-subtle,
  var(--color-surface-muted, #fff7e0))`. Hoje é inofensivo porque
  `--color-warning-subtle` existe, mas a cadeia de alternativas é código morto
  e engana quem a lê.
- **Contraste verificado automaticamente.** `ui/contrast.test.ts` calcula
  WCAG 2.1 para 36 pares de tokens, nos dois temas. Não cobre todos os pares
  possíveis, só os que a interface combina de facto.

### 2.2 Espaçamento

`--space-1` (0.25rem) a `--space-6` (2rem) e `--space-8` (3rem). Não existe
`--space-7`: a escala salta de 2rem para 3rem.

Medido: só 2 valores em píxeis fora de tokens nas propriedades de espaçamento
(`margin: -1px` em `styles.css:509`, para o texto só para leitores de ecrã, e
`gap: 2px` em `styles.css:781`). **O problema de espaçamento não está no CSS, está
nas páginas:** os 231 `style={{…}}` usam sobretudo margens e, segundo a auditoria
de 26/11, existem classes de layout `stack`, `row` e `spread` que os substituem.
Essa correspondência não foi reverificada nesta medição.

### 2.3 Tipografia

- **Famílias:** `--font-sans` (pilha de sistema) e `--font-mono` (para
  identificadores e valores tabulares).
- **Tamanhos:** `--text-xs` (0.75rem), `--text-sm` (0.875rem),
  `--text-base` (1rem), `--text-lg` (1.125rem), `--text-xl` (1.375rem),
  `--text-2xl` (1.75rem). Não houve tamanhos literais fora desta escala.
- **Altura de linha:** não há token. Há `line-height: 1.5` literal (`styles.css:114`).
- **Pesos:** não há tokens. Medidos: `500` (1 vez), **`550` (1 vez)**, `600` (6
  vezes), **`650` (3 vezes)**, `700` (1 vez). Os valores 550 e 650 não são
  pesos de fontes de sistema comuns: dependem de a fonte escolhida ter pesos
  intermédios, que a pilha `--font-sans` pode não ter. Não foi verificado o
  aspeto real em cada plataforma.

### 2.4 Raio e bordas

- **Raio:** `--radius-sm` (4px), `--radius-md` (8px), `--radius-lg` (12px).
- **Literal fora de token:** `border-radius: 999px` em `styles.css:301` (forma
  de pílula). É o único raio fora da escala.
- **Largura de borda:** não há token. O valor `1px` não foi contado.

### 2.5 Sombras

`--shadow-sm` e `--shadow-md`. Não há sombra literal. **O tema escuro não
redefine as sombras**, o que é coerente com o desenho atual mas deve ser uma
decisão explícita.

### 2.6 Iconografia

**Sem biblioteca de ícones.** Medido a 05/12: nenhum `<svg>` nem ícone em componentes.
Desde 20/12 há um único `<svg>`, o símbolo da marca em `ui/BrandLogo.tsx`; não é um
sistema de ícones (ver [08](08-reconciliacao-pos-19-12.md), R6). Os estados (sucesso, aviso, erro) são comunicados por cor e texto. Esta é uma
restrição a registar: qualquer ícone novo obriga a escolher uma biblioteca, o que
é uma dependência estrutural e exige aprovação do proprietário.

### 2.7 O que não tem token

Medido ou verificado por pesquisa: foco visível, `z-index` e movimento
(transições, animações). Não foi verificado como o foco é estilizado; a pesquisa
por `:focus-visible` fica para a próxima execução, junto com a acessibilidade.

---

## 3. Problemas identificados

Ordenados por impacto na futura Component Library:

1. **Duplicação de campos de montante** em `BenefitCardsPage.tsx` (`MoneyInput`) e
   provavelmente noutros ecrãs. Risco: três variantes de validação de montante, o
   que afeta a integridade financeira. Prioridade alta.
2. **231 `style={{…}}` em 31 ficheiros de páginas.** Dificulta alterar o espaçamento
   de forma consistente e impede que um componente se mantenha sozinho.
3. **Tema escuro sem controlo manual**, e tema escuro com valores literais.
4. **Pesos tipográficos fora de escala** (550 e 650).
5. **Token referido e não definido** (`--color-surface-muted`).
6. **Sem Storybook nem sítio para ver componentes isolados.** Os estados de erro,
   vazio e carregamento só se veem navegando pela aplicação.
7. **Iconografia inexistente.** Não é um defeito hoje, mas limita a navegação
   e os estados.

---

## 4. Propostas

Estas propostas não estão implementadas. Cada uma será um lote pequeno, com um
critério de aceitação verificável.

### 4.1 Tokens

| Lote | Proposta | Risco | Critério de aceitação |
| --- | --- | --- | --- |
| T1 | Remover a alternativa `--color-surface-muted` ou defini-la | R0/R1 | Nenhuma referência a tokens não definidos (pesquisa automática) |
| T2 | Tokens de peso (`--font-weight-regular/medium/semibold/bold`) e substituir 550 e 650 por um peso da escala | R1, altera aspeto | Revisão visual nos dois temas e em 390 px |
| T3 | Token de pílula (`--radius-pill`) | R0 | Sem `border-radius` literal fora de `:root` |
| T4 | Token de altura de linha | R0 | Sem `line-height` literal fora de `:root` |
| T5 | Token de foco visível | R1 | Decisão de desenho registada antes da implementação |
| T6 | Decidir se o tema escuro tem seletor manual (`[data-theme]`) | Decisão do proprietário | ADR se for aprovado |

T2 altera o aspeto visível. Segundo o Engineering Standard, isto exige prova em
browser antes de integrar, porque os testes unitários não veem peso tipográfico.

### 4.2 Estilos de página

Substituir `style={{…}}` por classes de espaçamento, uma página por PR, como
já previsto na proposta de 26/11. A ordem deve começar pelas páginas que já usam
componentes `ui/`, para não misturar duas migrações.

---

## 5. Decisões que dependem do proprietário

1. **Tema escuro manual** (T6): sim ou não, e com que prioridade.
2. **Iconografia:** manter sem ícones até haver necessidade, ou escolher biblioteca.
   Qualquer biblioteca é dependência estrutural.
3. **Reabrir o ADR-0003 (MUI)?** O mandato F-DS em
   [04-queued-mandates](../plans/04-queued-mandates.md#f-ds--design-system-e-storybook)
   reabre a escolha de design system com base no código real. Se a conclusão
   divergir do ADR-0003, o procedimento é um ADR novo que substitui a parte
   relevante. **Este documento não toma essa decisão.**

---

## 6. Limitações desta medição

- Pesquisas textuais, não análise sintática: podem existir valores dinâmicos que
  não aparecem como literais.
- Não foi executada a aplicação nem o teste de contraste nesta execução.
- O âmbito não inclui `apps/api`, que não tem componentes de interface.
- Não foi verificado leitor de ecrã nem navegação por teclado (como já indicado
  na proposta de 26/11).
