# ADR-0044 — Gestão de estado no frontend: manter React Query e não adotar Redux Toolkit agora

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite (19/12/2026) |
| **Data** | 2026-12-19 |
| **Gate** | — (investigação da issue #155; não está ligada a um Gate) |
| **Aprovador** | Proprietário, 19/12/2026: aprovação geral das decisões propostas pelo agente, incluindo a migração para router de dados (ponto 3). |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

A issue #155 pede uma avaliação de gestão de estado antes de implementar a proteção
de alterações não guardadas (#252, UI-022). O proprietário preferiu Redux Toolkit
como candidato, sem decisão tomada.

Estado verificado no código de `main` (commit `1f8ea1d`), a 19/12/2026:

- **Dados do servidor:** TanStack Query (`@tanstack/react-query` 5.x), com
  `QueryClient` criado em `apps/web/src/main.tsx`. Cerca de 48 ficheiros usam
  `useQuery` ou `QueryClient`.
- **Estado global de cliente:** não existe. Não há `createContext`, `useReducer`,
  nem store global. Não há `localStorage` nem `sessionStorage`.
- **Estado de formulário:** local, com `useState` em cerca de 39 ficheiros.
- **Routing:** `react-router-dom` 7.18.8 com `BrowserRouter` (`main.tsx`) e `Routes`
  (`App.tsx`). É um router declarativo, não um router de dados.
- **Proteção de alterações:** não existe. O único ponto com `dirty`/`beforeunload`
  é `apps/web/src/platform/pages/BackupPage.tsx`, sem mecanismo reutilizável.

Restrições aplicáveis:

- AGENTS.md exige aprovação do proprietário para dependências estruturais, incluindo
  bibliotecas de estado, e para alterações de fronteiras de módulo.
- Um único mantenedor. Cada camada nova tem de ser compreendida e mantida durante
  anos.
- O ADR-0036 já autorizou i18next e react-i18next. Esta decisão não os altera.

### Facto verificado sobre o `useBlocker`

No código instalado do `react-router` 7.18.8
(`dist/development/chunk-RDDDY3DX.mjs`), `useBlocker` chama
`useDataRouterContext`. Fora de um router de dados lança o erro «must be used
within a data router». Com `BrowserRouter`, o bloqueio de navegação interna
**não está disponível** sem migrar o router.

Isto significa que Redux, sozinho, não resolve a navegação interna. A decisão de
#155 precisa de ser sobre o router e sobre onde vive o estado de «formulário
sujo».

Não foi feita prova de conceito numa branch da aplicação. A conclusão acima vem da
leitura do código da dependência, não de um teste num browser.

## Decisão

1. **Dados do servidor continuam no TanStack Query.** Não se cria um espelho do
   modelo de domínio em nenhum store de cliente. É a regra já escrita em
   `main.tsx`, e esta decisão confirma-a.

2. **Não se adota Redux Toolkit, Zustand nem outro store global agora.** Não existe
   hoje estado de cliente partilhado que o justifique. Acrescentar uma dependência
   estrutural sem um problema atual viola o AGENTS.md («não se criam camadas que
   não resolvam um problema atual»). Esta decisão reabre-se quando houver estado de
   cliente partilhado entre módulos (ver «Quando reconsiderar»).

3. **A proteção de alterações não guardadas (#252) usa o `useBlocker` do React
   Router, com migração para router de dados.** Concretamente:
   - `main.tsx` passa a usar `createBrowserRouter` e `RouterProvider`, em vez de
     `BrowserRouter`. As rotas de `App.tsx` mantêm-se; só muda a montagem.
   - Um hook reutilizável, por exemplo `useUnsavedChanges(isDirty)`, chama
     `useBlocker` e um listener de `beforeunload` para recarregamento e fecho.
   - Os testes de rota passam a usar `createMemoryRouter` com `RouterProvider`.
     Hoje o `test-utils.tsx` usa o router declarativo e tem de ser atualizado.
   - O estado «sujo» fica local a cada formulário. Não sobe para um store.

4. **Formulários continuam com estado local.** Não se adota uma biblioteca de
   formulários (por exemplo react-hook-form) nesta fase. A proteção de #252 só
   precisa de saber se há alterações, não de gerir a validação.

5. **Autorização continua fora do frontend.** O estado de sessão vem do
   `me` do React Query. Nenhuma decisão de acesso passa para o cliente.

## Matriz de comparação

Avaliação qualitativa. Não foram medidos tamanho de bundle nem versões atuais;
esses números ficam para o PR de adoção, se houver.

| Critério | Manter atual (Query + estado local) | Redux Toolkit | Zustand | Context / useReducer |
| --- | --- | --- | --- | --- |
| Problema que resolve hoje | Não há problema por resolver | Estado de cliente partilhado (não existe) | Idem | Idem |
| Risco de duplicar cache do servidor | Nenhum | Alto se usado para dados do servidor | Idem | Médio |
| Nova dependência estrutural | Não | Sim | Sim | Não |
| Bloqueio de navegação interna | Não resolve | Não resolve (depende do router) | Não resolve | Não resolve |
| Testabilidade | Boa, já coberta | Boa, mais cerimónia | Boa | Boa |
| Carga de manutenção para um mantenedor | Mínima | Maior | Média | Mínima |
| Licença | — | MIT (a confirmar no PR) | MIT (a confirmar no PR) | — |

Redux Toolkit é um bom conjunto de ferramentas para estado de cliente complexo.
Aqui o estado de cliente é quase inexistente, e o problema concreto (#252) é de
router.

## Alternativas consideradas

### Alternativa A — Redux Toolkit como store global

Recusada por agora. Não há estado de cliente partilhado que o justifique. Usado
para dados do servidor, duplicaria o TanStack Query e criaria a divergência que
o `main.tsx` proíbe. Usado só para «formulário sujo», não resolve a navegação
interna, que é um problema do router. Reabre-se se o critério de «Quando
reconsiderar» se verificar.

### Alternativa B — Zustand ou Context para o estado «sujo»

Recusada. Um registo global de formulários sujos seria um store disfarçado, sem
ganho sobre um hook local mais `useBlocker`. Context acrescentaria re-renderizações
em árvores grandes sem problema medido que as justifique.

### Alternativa C — Só `beforeunload`

Recusada como solução completa. Cobre recarregamento e fecho do separador, mas não
a navegação interna do router, que é o caso de UI-022. Mantém-se como complemento
do hook.

### Alternativa D — Biblioteca de formulários (react-hook-form ou equivalente)

Adiada. Resolveria validação e estado de formulário em conjunto, mas é uma dependência
estrutural sem problema atual que o justifique. A proteção de #252 não precisa dela.

### Alternativa E — Manter `BrowserRouter` e aceitar a limitação

Recusada como definitiva. O AGENTS.md e UI-022 exigem proteção da navegação
interna. Pode ser a solução de curto prazo se a migração for recusada (ver
«Consequências», riscos).

## Consequências

### Positivas

- Nenhuma dependência nova. A proteção de #252 usa `react-router-dom` já instalado.
- Dados do servidor continuam numa única fonte (TanStack Query).
- O estado de formulário fica perto do formulário, como hoje.

### Negativas

- A migração para `createBrowserRouter` toca na montagem da aplicação (`main.tsx`)
  e nos testes de rota (`test-utils.tsx`). É uma alteração de routing e de
  fronteira de navegação, por isso exige aprovação do proprietário.
- Cada formulário que quiser proteção tem de ligar o hook. Não é automático.
- A escolha de Redux, se vier a ser preferida, fica adiada; não se perde nada,
  mas o trabalho de estado partilhado fica por fazer.

### Riscos aceites

- Se a migração do router introduzir regressões de navegação, o plano de reversão
  é voltar a `BrowserRouter` e aceitar a limitação de UI-022 até nova decisão.
- Não foi verificado num browser real que o `useBlocker` se comporta bem com
  `StrictMode` e com o fluxo de logout e expiração de sessão. Esses percursos
  têm de ser cobertos no PR de #252 (exigência já incluída nos critérios de
  aceitação de #252).

## Quando reconsiderar

- Aparecer estado de cliente partilhado entre três ou mais módulos que não cabe
  em contexto de rota nem em cache do servidor (medível pelo número de
  componentes que precisam de o ler e escrever sem relação de pai e filho).
- O hook `useUnsavedChanges` precisar de coordenar mais de uma árvore de
  formulários na mesma página, com duplicação de lógica comprovada.
- O `useBlocker` deixar de cobrir o caso de logout ou expiração sem patches locais.

## Notas

- Este ADR não altera a aprovação de #5 (Design System) nem de #155 como issue. A
  issue #155 deve ser fechada ou atualizada pelo proprietário depois da aprovação.
- Não foram introduzidas dependências. Nenhum ficheiro de aplicação foi alterado
  por este ADR.
- Segue o template em [adr-template.md](adr-template.md).

## Revisão de 23/12/2026

Revisão feita sobre `origin/main` (commit `ca812d7f`), sem alterar a decisão acima.
Confirma-se a decisão; registam-se o estado de implementação e dois problemas concretos.

### Estado verificado

- **Implementado:** `main.tsx` usa `createBrowserRouter` e `RouterProvider`.
  `test-utils.tsx` usa `createMemoryRouter`. O componente
  `ui/patterns/UnsavedChangesGuard.tsx` chama `useBlocker` e `beforeunload`, e tem
  testes unitários e história de Storybook.
- **Consumidores:** `UnsavedChangesGuard` é usado em 16 ficheiros e `useIsDirty`
  em 18, com a primeira renderização como linha de base.
- **Estado global de cliente:** continua inexistente. Não há `createContext`,
  `useContext`, `useReducer`, Zustand, Redux, Jotai, Valtio nem SWR no código de
  `apps/web/src` nem nas dependências de `apps/web/package.json`.
- **Estado persistido no cliente:** só a preferência de tema, em `localStorage`,
  através de `readStoredTheme` e `storeTheme` (`theme/theme.ts`), com tratamento de
  erro para modo privado. É um caso isolado e não justifica um store.
- **Dados do servidor:** TanStack Query, com cerca de 55 chaves distintas,
  183 ocorrências de `queryKey` e 74 chamadas a `invalidateQueries`. Verificou-se por script que os literais usados em invalidações,
  `setQueryData` e `getQueryData` correspondem a uma `queryKey` definida; chaves
  passadas em variáveis não foram verificadas.

### Problemas concretos

1. **Linha de base do `useIsDirty` nunca se renova após gravar.** A linha de base é
   o primeiro render. Num formulário que se mantém montado após um envio com sucesso,
   os campos que não são repostos e que foram alterados pela pessoa continuam
   diferentes da linha de base. A navegação seguinte pede confirmação mesmo com tudo
   gravado. Exemplo verificado por leitura: `pages/RatesPage.tsx`, que repõe `rate` e
   `source` após gravar, mas não `fromCurrency`, `toCurrency` nem `referenceDate`.
   Não encontrei, por pesquisa, teste que cubra este percurso (pesquisa não exaustiva). O comentário de `useIsDirty` já
   indica a solução (desmontar o formulário ou guardar a sua própria linha de base),
   mas nenhum caller a aplica de forma uniforme.
   **Não corrigido nesta revisão:** a correção exige decidir a API partilhada (por
   exemplo, devolver uma função `markSaved` ou aceitar uma linha de base explícita),
   o que altera cerca de 20 ficheiros. Fica como tarefa própria.

2. **Chaves de consulta escritas à mão (183 ocorrências).** Não há um módulo
   de fábrica de chaves. Hoje não há divergência, mas uma chave renomeada numa
   consulta sem a respetiva invalidação deixa dados obsoletos sem erro de compilação.
   Remédio barato e sem dependência: um módulo `lib/query-keys.ts` com funções
   tipadas por recurso. Não foi feito nesta revisão, por ser uma alteração transversal.

### Critérios de «Quando reconsiderar»

Nenhum dos três critérios se verifica: não há estado de cliente partilhado entre
módulos, nem coordenação de várias árvores de formulários com lógica duplicada
comprovada, nem falha do `useBlocker` no caso de logout ou expiração (esses
percursos não mudam a rota, como indica o comentário de `UnsavedChangesGuard`).

### Recomendação

Manter a decisão. Não adotar biblioteca de estado. Tratar os dois problemas acima
como trabalho próprio, por esta ordem: primeiro a linha de base do `useIsDirty`, com
teste de regressão antes da correção (é um defeito de UX com risco de perda de
confiança, não de dados), depois o módulo de chaves de consulta.

Não foi feita prova de conceito nem medição de bundle ou de renderizações nesta
revisão. Os números acima são contagens por pesquisa de texto e script no código.

## Revisão de 25/12/2026

Revisão feita sobre `origin/main` (commit `01ef7de2`, 29 commits depois da revisão de
23/12). A decisão mantém-se. Não houve alteração de código.

### Estado verificado de novo

- **Estado global de cliente:** continua inexistente. Não há `createContext`,
  `useReducer`, Zustand, Redux, Jotai ou SWR em `apps/web/src` nem em
  `apps/web/package.json`.
- **Estado persistido no cliente:** continua só a preferência de tema
  (`apps/web/src/theme/theme.ts`).
- **Dados do servidor:** TanStack Query em 50 ficheiros não de teste com `useQuery`
  ou `useMutation`; 43 ficheiros com `queryKey`; 79 linhas com `invalidateQueries`
  ou `setQueryData`. Chaves ainda escritas à mão, sem módulo de fábrica.
- **Proteção de alterações:** `ui/patterns/UnsavedChangesGuard.tsx` está implementado
  e é usado por 18 ficheiros não de teste através de `useIsDirty`.
- **Issue #155:** fechada. Esta revisão não a reabre nem comenta.

### Problema concreto confirmado: linha de base do `useIsDirty`

O defeito descrito em 23/12 mantém-se em `main`. Em
`apps/web/src/modules/finance/pages/RatesPage.tsx`, `onSuccess` repõe apenas `rate`
e `source`. `fromCurrency` (inicial `'BRL'`), `toCurrency` e `referenceDate` não são
repostos. Depois de gravar, uma alteração a estes campos deixa o formulário «sujo»,
e a navegação seguinte pede confirmação mesmo com tudo gravado.

A correção continua a ser uma decisão de API partilhada (`markSaved` ou linha de base
explícita, com alteração de cerca de 18 ficheiros). Não foi feita nesta revisão,
porque ultrapassa o mandato de correções locais. Antes de a corrigir, é necessário
um teste de regressão que reproduza o caso de `RatesPage`.

### Recomendação

Manter a decisão. Tratar primeiro a linha de base do `useIsDirty` (com teste de
regressão), depois o módulo de chaves de consulta. Ambas são tarefas próprias e
dependem de aprovação do proprietário quando afetam a API partilhada.

Não foi feita prova de conceito nem medição de bundle ou de renderizações. Os números
são contagens por pesquisa de texto no código, sem testes executados nesta revisão.

## Nota de 30/12/2026

Os dois problemas concretos acima ficam resolvidos, sem alterar a decisão nem acrescentar dependências:

- **Linha de base (#619):** `useSavedBaseline` devolve `markSaved`, usado só pelos formulários que sobrevivem à gravação. `useIsDirty` mantém a mesma forma, por isso os restantes ficheiros não mudaram.
- **Chaves de consulta (#620):** vivem em `apps/web/src/lib/query-keys.ts`, e o ESLint recusa uma chave escrita à mão fora dos testes.
