# Padrões de componente — contratos, estados, montantes e acessibilidade

**Medido a:** 06/12/2026, sobre `origin/main` (`fe239c6`), sem alterar código.
**Plano mestre:** [16-biblioteca-componentes-storybook.md](../plans/16-biblioteca-componentes-storybook.md).
**Inventário:** [01-inventario-e-tokens.md](01-inventario-e-tokens.md).
**Tokens:** [17-tokens-de-design.md](../plans/17-tokens-de-design.md) (identificadores T1–T7 e D-T1–D-T6; não se repetem aqui).
**Decisão de origem:** [13-design-system-proposta.md](../plans/13-design-system-proposta.md).

Este documento fixa **como um componente de `apps/web/src/ui/` se comporta**: a
forma das props, os estados que tem de cobrir, a forma de mostrar montantes, os
nomes acessíveis e o modelo de documentação e de testes. Separa o que existe
(secções 1 e 2) do que se propõe (secções 3 a 6). Nada aqui está implementado.

Os números são pesquisas de texto sobre `apps/web/src` em produção (sem `*.test.*`).
Não se abriu a aplicação no browser.

---

## 1. Estado atual

### 1.1 O que é um componente nesta base

A [regra do README de `ui/`](../../apps/web/src/ui/README.md) é o critério em
vigor: um componente só entra com pelo menos dois usos reais e sem regras de
negócio. Medido em `origin/main`:

| Componente | Usos em `apps/web/src` (sem testes; inclui a própria `ui/`) | Observação |
| --- | --- | --- |
| `Button` | 39 | Transversal; `busy` em 6 usos nas páginas (4 ficheiros) |
| `ErrorAlert` | 50 | Padrão de erro dominante |
| `Field` (render-prop, base dos campos) | 20 em `BenefitCardsPage` | Ver 1.4: é uma cópia local, não o da `ui/` |
| `TextField` | 25 | |
| `SelectField` | 15 | |
| `DecimalInput` | 10 | Só usado via `MoneyField` ou direto |
| `QueryState` | 18 | |
| `Alert` (direto, com `tone`) | 18 | Usado fora de `ErrorAlert` para avisos e informação |
| `Loading` | 6 | |
| `StatCard` | 7 | **Cumpre a regra dos dois usos.** O inventário de 05/12 pedia que provasse dois usos; a contagem atual cumpre-o |
| `FormCard` | 2 | Cumpre o mínimo de dois usos |
| `MoneyField` | 3 | |

Contagens por padrão de texto (`<Nome` ou `busy=`), sem ficheiros de teste. Não
distinguem o tipo de ação de cada uso de `busy`; ver secção 9.

### 1.2 Convenções que já funcionam

Estes padrões estão no código e devem ser mantidos:

- **Montantes são strings.** `TextField`/`DecimalInput` recebem e devolvem
  `string`; a leitura é feita por `lib/amount` (`amountRule`, `readField`). Nenhum
  componente recebe `number` para dinheiro.
- **Erros de API passam por um único ponto.** `problemMessage` converte
  `ProblemDetails` numa frase (incluindo `errors` por campo); `ErrorAlert` é a
  forma de o mostrar.
- **Mensagens anunciadas.** `Alert` usa `role="alert"` para `tone="error"` e
  `role="status"` para `warning` e `info`. `Loading` usa `role="status"`.
- **Campos com nome.** `Field` liga `<label>` e campo por `useId`; a ajuda
  (`hint`) entra em `aria-describedby`.
- **Formulários.** `FormCard` nomeia o `<form>` pelo título (`aria-labelledby`),
  ignora o duplo envio quando `pending` e mostra o erro acima dos campos.
- **Diálogo nativo.** `ConfirmDialog` usa `<dialog>` com `showModal`, Escape
  cancela e o foco volta ao elemento que abriu o diálogo.
- **`Button` com `type="button"` por omissão.** Evita submeter formulários por
  acidente.

### 1.3 Testes que existem

`ui.test.tsx` tem sete comportamentos nomeados (`Button`, campos, `FormCard`,
`QueryState`/`ErrorAlert`, `DataTable`, `ConfirmDialog`, `NavMenu`).
`contrast.test.ts` cobre 18 pares de texto em dois temas (36 verificações).

**Não têm teste próprio por nome:** `Alert`, `Loading`, `EmptyState`, `StatCard`,
`SelectField` e `TextField`. Podem estar cobertos indiretamente nas páginas; não se
verificou isso.

### 1.4 Desvios medidos

Cada desvio tem um identificador para a proposta da secção 4.

| ID | Desvio | Prova no código |
| --- | --- | --- |
| **G1** | `TextField`, `SelectField` e `MoneyField` **substituem** o `aria-describedby` que o chamador passa. `DecimalInput` **funde** os dois. | `ui/index.tsx`: `TextField` faz `{...rest}` e depois `aria-describedby={describedBy}`; `DecimalInput` usa `[rest['aria-describedby'], note].filter(...)` |
| **G2** | O texto de `busy` é fixo em «A guardar…» (`busyLabel` por omissão). Nenhum uso passa `busyLabel`. Qualquer botão ocupado diz «A guardar…», mesmo que a ação seja outra | `git grep busyLabel=` sem resultados |
| **G3** | `BenefitCardsPage.tsx` define `Field` e `MoneyInput` locais e usa o `Field` local 20 vezes. Duplica o que existe em `ui/` | `pages/BenefitCardsPage.tsx` (definições perto da linha 86 e 95, segundo o inventário de 05/12) |
| **G4** | Páginas usam `aria-describedby` em bruto com identificadores fixos (`imp-file-hint`, `map-dateformat-hint`, `map-extid-hint`) em vez de `Field`/`TextField` | `pages/ImportPage.tsx` linhas 624, 730 e 880 |
| **G5** | Há **dois vocabulários de tom**: `Alert` usa `error`, `warning`, `info`; `StatCard` usa `positive`, `negative`. Não há tom de sucesso em lado nenhum | `ui/index.tsx` (`Alert`, `StatCard`) |
| **G6** | `Loading` e `EmptyState` têm contentores diferentes: `Loading` é `<div class="empty">`; `EmptyState` é `<div class="card empty">`. Os dois aparecem lado a lado nas listas | `ui/index.tsx` |
| **G7** | `ConfirmDialog` não tem estado `busy`. Com a ação em curso, o botão continua ativo e a confirmação pode ser enviada duas vezes | `ui/index.tsx`, componente `ConfirmDialog` |
| **G8** | `DecimalInput` não usa `forwardRef`. Hoje não é preciso, mas o componente guarda o `ref` internamente e não pode ser focado de fora | `ui/index.tsx` |
G2, G4 e G7 têm impacto no utilizador. G1 é um defeito de acessibilidade em
campos que recebem `aria-describedby` do chamador; não se confirmou se algum uso o
faz hoje. G3 e G5 são de manutenção. G6 e G8 são de consistência ou de precaução.

---

## 2. Contratos de props

Estas são as regras que os componentes já seguem; o que não as segue está em G1 a G9.

| Regra | Exemplo | Estado |
| --- | --- | --- |
| Identificadores de props em inglês; texto visível em português europeu | `label`, `hint`, `busyLabel` | Cumprido |
| `onChange` recebe o **valor**, não o evento | `onChange: (value: string) => void` | Cumprido nos campos |
| Variantes por união de literais | `variant: 'primary' \| 'secondary' \| 'danger'` | Cumprido |
| Estados visuais por `tone`, nunca por cor | `tone: 'error' \| 'warning' \| 'info'` | Parcial (G5) |
| Nome acessível obrigatório | `label` obrigatório em campos; `title` em `ConfirmDialog` | Cumprido |
| Props do elemento nativo passam pelo `rest` | `...rest` em `Button`, `TextField`, `SelectField` | Cumprido, com a exceção de G1 |
| Sem valores de cor, tamanho ou espaço fixos no componente | Só classes e tokens de `styles.css` | Cumprido nos componentes; os estilos inline nas páginas estão medidos em [01](01-inventario-e-tokens.md) |

**Porque é que `onChange` recebe o valor.** Os campos já escondem o evento DOM. É a
razão pela qual `DecimalInput` pode devolver o texto digitado sem o interpretar.
Um componente novo segue a mesma regra.

---

## 3. Estados que cada componente tem de cobrir

Um componente que mostra dados tem de ter uma forma explícita para cada estado
seguinte. A tabela diz o que já existe e onde.

| Estado | Componente existente | Lacuna |
| --- | --- | --- |
| **Carregar** | `Loading`, `QueryState` | G6 (contentor diferente de `EmptyState`) |
| **Vazio** | `EmptyState` | G6 |
| **Erro** | `ErrorAlert`, `problemMessage`, `Alert tone="error"` | Erro de campo: ver `FormCard` e `DecimalInput` |
| **Ocupado** (ação em curso) | `Button busy` | G2 (texto fixo); G7 (diálogo sem `busy`) |
| **Aviso** | `Alert tone="warning"` | Sem lacuna |
| **Informação** | `Alert tone="info"` | Sem lacuna |
| **Sucesso** | Não existe | G5; ver D-C3 |
| **Desativado** | Atributo `disabled` nativo | Sem lacuna; o `Button` desativa também quando `busy` |

Regra de uso: `QueryState` é o caminho por omissão para dados de uma query. Só se
usa `Loading` ou `ErrorAlert` diretamente quando não há query.

---

## 4. Montantes

- Montantes são **strings** em todo o contrato de componente. A leitura
  (separadores, sinal, moeda) faz-se em `lib/amount`, nunca no componente.
- O campo de montante é `MoneyField`, que usa `DecimalInput` e `amountRule(currency, signed)`.
  Não se cria outro campo de montante. `MoneyInput` em `BenefitCardsPage` (G3) é a exceção a corrigir.
- Quando o texto lido tem separadores de milhares, o componente **mostra** o valor
  entendido («Lido como …»). Não se corrige em silêncio. Esta regra pertence ao
  `DecimalInput`; um componente novo que aceite montantes não a reimplementa.
- Valor de `StatCard` é `ReactNode`: quem chama formata o montante. Não há
  formatador comum na `ui/`. Antes de um segundo caso, decidir se o formatador
  entra em `lib/amount` (ver D-C4).

---

## 5. Acessibilidade dos componentes

Requisitos mínimos, por componente, que a documentação de cada um tem de confirmar:

| Requisito | Onde se aplica | Como se verifica hoje |
| --- | --- | --- |
| Nome acessível | Todo o campo, diálogo e formulário | Teste de `ui.test.tsx` para campos, `FormCard` e `ConfirmDialog` |
| Ajuda ligada ao campo | `hint` → `aria-describedby` | Teste de campos; falha com G1 |
| Erro anunciado | `Alert tone="error"` (`role="alert"`), `aria-invalid` no `DecimalInput` | Teste de `ErrorAlert`; `aria-invalid` não se confirmou pelos nomes dos testes |
| Estado ocupado | `Button busy` (`aria-busy`, `disabled`) | Teste de `Button` |
| Foco ao abrir e fechar | `ConfirmDialog` | Teste de `ConfirmDialog` (Escape); o foco de volta não aparece no nome do teste e não se avaliou em browser |
| Teclado | `NavMenu`, `DataTable`, `ConfirmDialog` | **Não medido**; exige browser |
| Contraste de texto | 18 pares em dois temas | `contrast.test.ts` |
| Contraste de bordas, foco e componentes não textuais (1.4.11, 3:1) | Campos, anel de foco, `busy` | **Não testado**; ver D-T e lote T3 do [plano 17](../plans/17-tokens-de-design.md) |
| Leitor de ecrã real | Todos | **Não avaliado** |

Sobre o que um teste de componente prova: um teste em jsdom prova nomes, atributos
e comportamento de eventos. **Não prova** contraste real, foco visível em
browser nem anúncios de leitor de ecrã. O [Engineering Standard, secção 3.5](../engineering/01-engineering-standard.md)
define quando isso exige browser.

---

## 6. Documentação de cada componente (modelo proposto)

Cada componente de `ui/` tem uma ficha com as secções seguintes. A ficha é a fonte
única; o Storybook, se aprovado, usa-a como índice e não a duplica.

1. **Para quê** e **quando não usar** (uma frase cada).
2. **Props:** tabela com nome, tipo, obrigatória, omissão e efeito.
3. **Estados:** uma linha por estado da secção 3 que o componente cobre.
4. **Acessibilidade:** os requisitos da secção 5 que se aplicam, e o que não se verificou.
5. **Montantes:** se aplicável, a regra da secção 4.
6. **Testes:** os nomes dos testes que o cobrem em `ui.test.tsx`.
7. **Exemplo com dados fictícios.** Nunca montantes, contas ou nomes reais.

Para a fase de Storybook, cada ficha gera uma *story* por estado da secção 3. Isto
fica planeado na área 5 do [plano 16](../plans/16-biblioteca-componentes-storybook.md)
e não exige dependência nova para existir como ficha.

Não se escrevem fichas para `DataTable` e `NavMenu` antes da área de acessibilidade
e testes (área 4 do plano 16); têm regras de teclado e de ecrã estreito que
precisam de medição em browser.

---

## 7. Propostas de lotes (componentes)

Lotes pequenos, um por PR, com o identificador C para não se confundir com os
lotes T do plano 17. Nenhum iniciado. A classificação de risco é provisória
(confirmação do revisor, conforme o [Engineering Standard](../engineering/01-engineering-standard.md)).

| Lote | Conteúdo | Resolve | Depende de | Risco provisório |
| --- | --- | --- | --- | --- |
| C1 | `TextField`, `SelectField` e `MoneyField` fundem o `aria-describedby` do chamador, como `DecimalInput`; teste novo | G1 | — | R1 |
| C2 | `busyLabel` sem texto fixo: texto neutro por omissão ou obrigatório por uso; rever os 7 usos de `busy` | G2 | D-C1 | R2 (texto visível) |
| C3 | `ConfirmDialog` aceita `busy` e desativa a confirmação | G7 | D-C2 | R2 |
| C4 | `BenefitCardsPage` usa `Field`/`TextField` e `MoneyField` da `ui/`; remover as cópias locais | G3 | — | R2 |
| C5 | Páginas com `aria-describedby` em bruto passam a `Field`/`TextField`, uma página por PR | G4 | C1 | R2 por página |
| C6 | Teste de `Alert`, `Loading`, `EmptyState` e `StatCard` por nome | Lacuna de 1.3 | — | R0 |
| C7 | Alinhar contentores de `Loading` e `EmptyState` | G6 | D-C3 | R2 |

C6 é o único lote que pode começar sem decisão do proprietário, por só
acrescentar testes. C1 também é pequeno e não depende de decisão, porque corrige
um comportamento que o próprio `DecimalInput` já resolve.

---

## 8. Decisões pendentes do proprietário

- **D-C1:** texto de `busy` por omissão. Propõe-se «A processar…», neutro, com
  `busyLabel` obrigatório quando a ação não é guardar.
- **D-C2:** `ConfirmDialog` com `busy` (desvio G7, secção 1.4). É uma pequena
  alteração de API durante o congelamento funcional; confirmar que conta como
  correção de estabilidade.
- **D-C3:** vocabulário de tom. Opções: (a) manter os dois vocabulários e documentar
  a diferença; (b) unificar em `neutral`, `positive`, `negative`, `warning`, `info`.
  Tom de sucesso é funcionalidade nova; com (b) fica no backlog.
- **D-C4:** formatador de montante para `StatCard` e listas: fica em `lib/amount`
  quando houver um segundo caso, ou não se cria.

Decisões de tokens (D-T1 a D-T6) continuam no [documento 17](../plans/17-tokens-de-design.md).

---

## 9. Limitações desta versão

- Pesquisas de texto sobre o código; não se abriu a aplicação nem se mediram
  estados visuais.
- Os usos de `busy` nas páginas (6) não foram lidos um a um: não se sabe quantos são «guardar»
  e quantos são outra ação. G2 é um risco confirmado pelo código, não por ecrã.
- `Field` local de `BenefitCardsPage` (20 usos) não foi comparado linha a linha com
  o `Field` da `ui/`.
- Contraste de bordas, foco e leitor de ecrã não foram avaliados (área 4 do plano 16).
- Sem alterações ao código, às dependências ou à configuração.

---

## 10. Continuidade

- **Próxima execução (área 4 do plano 16):** testes e acessibilidade dos
  componentes, a partir de C1 a C6 e da lacuna de 1.3. Começar pela verificação
  de G1 por teste, não por leitura.
- **Não se repete aqui:** inventário, tokens e plano. Quando um lote desta secção
  for iniciado, o estado passa para o plano 16.
