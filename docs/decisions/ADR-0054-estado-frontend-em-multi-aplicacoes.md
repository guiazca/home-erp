# ADR-0054 — Estado no frontend com várias aplicações: manter a arquitetura e fixar três regras

| Campo               | Valor                                                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Estado**          | Proposto (24/12/2026)                                                                                                                |
| **Data**            | 2026-12-24                                                                                                                           |
| **Gate**            | Fora de Gate (complementa [ADR-0044](ADR-0044-gestao-de-estado-no-frontend.md) e [ADR-0052](ADR-0052-estrutura-multi-aplicacoes.md)) |
| **Aprovador**       | — (avaliação pedida pelo proprietário a 23/12/2026, no âmbito dos novos módulos)                                                     |
| **Substitui**       | —                                                                                                                                    |
| **Substituído por** | —                                                                                                                                    |

## Contexto

O [ADR-0044](ADR-0044-gestao-de-estado-no-frontend.md) decidiu manter TanStack Query
para dados do servidor, não adotar Redux Toolkit nem outro store global, e usar
`createBrowserRouter` com `useBlocker` para alterações não guardadas. A PR #577
(`docs/adr-estado-frontend-revisao-20261223`) regista uma revisão desse ADR, já
integrada em `main` (23/12/2026); este ADR não a repete.

O [ADR-0052](ADR-0052-estrutura-multi-aplicacoes.md) passa a ter várias aplicações
num só monólito. Os quatro módulos novos (`game-deals`, `mail`, `price-tracking`,
`video-downloads`) existem no frontend só como pastas com `README.md`, sem código
de ecrãs nem de estado. Ou seja, ainda não há estado novo para avaliar; há a
estrutura que o estado terá de respeitar.

Estado verificado no código de `origin/main` (commit `7e4a8560`), a 24/12/2026:

- **Dados do servidor:** TanStack Query em 50 ficheiros de `src` que usam `useQuery` ou
  `useMutation`. Não há `createContext`, `useReducer`, Zustand nem Redux.
- **Chaves de consulta:** literais e planas, sem prefixo de aplicação nem de módulo
  (por exemplo `['accounts']`, `['categories']`, `['providers']`, `['inbox-counts']`).
- **Sessão:** o logout (`App.tsx`, `SignOut`) acaba em `window.location.replace('/')`,
  ou seja, uma recarga completa. A cache do TanStack Query é descartada com a página,
  e não há fuga de dados entre sessões. Não é preciso `queryClient.clear()`.
- **Preferências persistidas:** só o tema, em `localStorage` (`theme/theme.ts`).
- **Estado global mutável fora do React:**
  - `lib/format.ts` guarda o fuso horário do agregado numa variável de módulo
    (`householdTimeZone`), escrita durante a renderização de `App.tsx` (linha 200).
    Um componente já montado não é notificado se o fuso mudar, e a escrita em
    renderização é impura. Foi feito assim de propósito: os formulários têm de ver o
    fuso antes da primeira pintura, e um `useEffect` chegaria tarde.
  - `lib/installation.ts` guarda o idioma da instalação, carregado uma vez antes de
    desenhar (ADR-0048). É um padrão aceite.
- **Isolamento entre módulos:** não se encontrou importação de `modules/` a partir de
  `lib`, `ui` ou `platform` (verificado por pesquisa de texto).

## Decisão

1. **Mantém-se a arquitetura do ADR-0044.** Nenhum store global nem biblioteca nova.
   As condições de «Quando reconsiderar» do ADR-0044 não se verificam: não há estado
   de cliente partilhado entre três ou mais módulos.

2. **Chaves de consulta com prefixo de aplicação.** Cada aplicação do ADR-0052 usa
   como primeiro segmento a sua chave (`['finance', 'accounts']`, `['mail', 'inbox']`).
   Dados que são do agregado e usados por várias aplicações (por exemplo `me`,
   `instance-public`) mantêm chave de plataforma (`['platform', 'me']`). A regra
   aplica-se a código novo desde já. Migrar as chaves existentes (cerca de 41
   ficheiros fora de testes em `modules`, `platform` e `lib`) fica para um PR próprio, com testes que comprovem que as invalidações
   continuam a acertar. Sem prefixo, duas aplicações com a mesma entidade (por
   exemplo contas) partilhariam cache sem o pretender.

3. **Estado de aplicação só dentro da aplicação.** Estado de cliente de uma
   aplicação vive na sua pasta em `modules/<chave>` e não é exportado para outra.
   O que duas aplicações usarem passa para `ui/`, como o ADR-0052 já prevê.
   Não se cria store partilhado para isso.

4. **O fuso horário do agregado não fica como alteração de estado global nesta fase.**
   Fica documentado como dívida. Não se corrige sem uma decisão sobre a forma
   (por exemplo, um contexto de plataforma fornecido antes das rotas). Essa mudança
   toca em todos os formulários de data e exige prova de conceito e teste próprio.

5. **Preferências de utilizador continuam em `localStorage`, só para o tema.** Uma
   nova preferência persistida exige este mesmo tipo de justificação e uma chave
   prefixada (`home-erp.<área>.<nome>`), para não colidir.

## Alternativas consideradas

- **Zustand ou Redux para o estado de cada aplicação.** Recusado. Cada aplicação
  nova ainda não tem estado de cliente; adicionar a biblioteca antes do problema
  é o que o AGENTS.md proíbe.
- **Contexto de aplicação por módulo.** Recusado por agora. Não há estado partilhado
  por árvores de componentes que o justifique, e um contexto por aplicação
  acrescentaria re-renderizações sem medição que as justifique.
- **Uma cache por aplicação (dois `QueryClient`).** Recusado. Duplicaria o
  mecanismo e impediria invalidar dados comuns (como `me`) de forma consistente.

## Consequências

- Código novo de `game-deals`, `mail`, `price-tracking` e `video-downloads` segue
  o prefixo de chaves e a regra de isolamento desde o primeiro ecrã.
- A migração das chaves existentes e a correção do fuso horário ficam como
  trabalho futuro, sem prazo. Nenhum dos dois bloqueia os novos módulos.
- Não foi feita prova de conceito nem medição de renderizações. As afirmações
  acima vêm da leitura do código e de pesquisa de texto, não de execução.

## Quando reconsiderar

- Duas aplicações precisarem de editar o mesmo estado de cliente em tempo real.
- Aparecer um segundo caso de fuso horário ou de preferência com a mesma forma
  que exija leitura reativa fora de componentes.
- Uma colisão de chaves de consulta causar dados errados numa aplicação em
  produção.

## Notas

- Não foi alterado código de aplicação. Esta alteração é só documentação.
- Não foram introduzidas dependências.
- Segue o template em [adr-template.md](adr-template.md).
