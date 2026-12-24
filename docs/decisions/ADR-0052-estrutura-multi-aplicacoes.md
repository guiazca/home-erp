# ADR-0052 — Organização definitiva: plataforma e aplicações num só monólito, amarradas por uma chave

| Campo               | Valor                                                                                                                                                                                                    |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Estado**          | Proposto (23/12/2026). A integração do PR que traz este ADR vale como aceitação.                                                                                                                         |
| **Data**            | 2026-12-23                                                                                                                                                                                               |
| **Gate**            | Fora de Gate (arquitetura transversal)                                                                                                                                                                   |
| **Aprovador**       | — (pedido do proprietário a 23/12/2026: definir já a organização definitiva de um sistema com várias aplicações, sem ficar preso ao que o repositório tem hoje)                                          |
| **Substitui**       | O catálogo de módulos de [01-module-boundaries](../architecture/01-module-boundaries.md) e os alvos 2 e 3 da [proposta #103](../plans/22-organizacao-do-monorepo-proposta.md). Não substitui nenhum ADR. |
| **Substituído por** | —                                                                                                                                                                                                        |

## Contexto

O Home ERP vai deixar de ser só o Financeiro. Estão previstos a Central de e-mails
(#4), o Downloader de vídeos (#25), o Seguidor de preços (#26), o Monitor de jogos
(#34), o seletor de módulos (#29) e o catálogo de aplicações (#30). Vários agentes vão
trabalhar neles em paralelo. O proprietário pediu uma organização que não tenha de
ser trocada mais tarde.

Estado verificado em `main` (`ca812d7f`), a 23/12/2026:

- **API:** 38 pastas planas em `apps/api/src`. Plataforma (`auth`, `people`,
  `instance`, `backup`) e Financeiro (`ledger`, `cards`, `contracts`) estão ao mesmo
  nível, sem distinção.
- **Fronteiras:** a regra de lint proíbe `../*/*/*`. Não apanha
  `../cards/statement-math`, e bloqueia `../../shared/money` a partir de uma pasta
  mais funda. Nenhum módulo tem `index.ts`. Há importações de ficheiros internos
  entre módulos. A fronteira do [ADR-0001](ADR-0001-modular-monolith.md) existe por
  convenção, não por ferramenta.
- **Web:** 226 ficheiros numa só pasta `pages`. `App.tsx` (408 linhas) tem o menu e
  todas as rotas.
- **Dados:** um `schema.prisma` com 1989 linhas e 57 modelos, tudo no esquema
  `public`.
- **Segundo plano:** não há fila nem worker. O outbox do
  [ADR-0011](ADR-0011-postgres-outbox-worker.md) está decidido e não implementado.
  Quatro das cinco aplicações novas precisam de tarefas agendadas e de chamadas a
  serviços externos.

### O que o mercado faz

- **Monólito modular com fronteiras verificadas por ferramenta.** A Shopify manteve um
  monólito e criou o Packwerk. O balanço deles: pastas e regras estáticas são o
  primeiro passo, as violações antigas têm de poder ficar registadas como dívida para
  que as novas falhem, e sem fronteira nos dados o acoplamento continua.
- **ERP por aplicações com manifesto.** No Odoo, cada módulo declara nome,
  dependências e se é uma «aplicação». A integração entre dois módulos vive num módulo
  de ligação, para nenhum dos dois conhecer o outro.
- **Fronteiras declaradas no lint.** O Nx usa etiquetas por projeto; o
  `eslint-plugin-boundaries` faz o mesmo sem Nx. Ambos pressupõem uma pasta por
  unidade e uma entrada pública.
- **Dados separados por módulo dentro da mesma base.** Um esquema PostgreSQL por
  módulo é a fronteira de dados habitual num monólito modular. O Prisma suporta vários
  esquemas e vários ficheiros `.prisma`.

O padrão comum: uma unidade nomeada, uma pasta, uma entrada pública, dados próprios,
dependências declaradas e verificação automática. Nada disto exige vários
repositórios nem vários serviços.

## Decisão

### 1. Três níveis, com nomes fixos

| Nível          | O que é                                                   | Exemplos                                                                                                                       |
| -------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Plataforma** | O que todas as aplicações usam e nenhuma possui           | identidade, agregado, pessoas, acessos, registo de aplicações, tarefas, credenciais, armazenamento, backup, auditoria, sistema |
| **Aplicação**  | Um produto que o utilizador escolhe no seletor            | Financeiro, Central de e-mails, Seguidor de preços                                                                             |
| **Módulo**     | Uma pasta NestJS dentro de uma aplicação ou da plataforma | `cards`, `ledger`, `people`                                                                                                    |

«Módulo», no uso corrente do proprietário, corresponde aqui a **aplicação**. O
Financeiro é uma aplicação como as outras.

### 2. Uma chave por aplicação amarra tudo

Cada aplicação tem uma **chave** estável, em inglês e em kebab-case. Não muda depois
de existir em dados. Tudo o que pertence à aplicação deriva dela:

| O quê                         | Regra                                  | Exemplo para `price-tracking`           |
| ----------------------------- | -------------------------------------- | --------------------------------------- |
| Código da API                 | `apps/api/src/modules/<chave>/`        | `apps/api/src/modules/price-tracking/`  |
| Código da interface           | `apps/web/src/modules/<chave>/`        | `apps/web/src/modules/price-tracking/`  |
| Rotas da API                  | `/api/v1/<chave>/...`                  | `/api/v1/price-tracking/items`          |
| Esquema PostgreSQL            | a chave em snake_case                  | `price_tracking.items`                  |
| Ficheiro do Prisma            | `apps/api/prisma/<chave>.prisma`       | `apps/api/prisma/price-tracking.prisma` |
| Modelos do Prisma             | prefixo em PascalCase                  | `PriceTrackingItem`                     |
| Textos                        | `<chave>.json` e `errors-<chave>.json` | `price-tracking.json`                   |
| Testes de integração          | `apps/api/test/integration/<chave>/`   | `.../price-tracking/items.itest.ts`     |
| Testes E2E                    | `apps/web/e2e/<chave>/`                | `.../price-tracking/lista.spec.ts`      |
| Ferramentas MCP               | prefixo com a chave em snake_case      | `price_tracking_list_items`             |
| Permissões, ativação, tarefas | identificadas pela chave               | `price-tracking`                        |

O caminho que o utilizador vê no browser pode ser em português (`/precos`). A chave
não se traduz.

Chaves reservadas: `finance`, `mail`, `price-tracking`, `game-deals`,
`video-downloads`. A plataforma usa o esquema `core`.

### 3. Árvore definitiva

```
apps/
  api/                      um processo HTTP e, do mesmo código, um processo worker
    prisma/
      schema.prisma         só gerador, ligação e lista de esquemas
      core.prisma           modelos da plataforma
      <chave>.prisma        modelos de cada aplicação
      migrations/
    src/
      main.ts               entrada HTTP
      worker.ts             entrada do worker (quando existir)
      app.module.ts
      shared/               funções puras de domínio: dinheiro, datas, identificadores
      platform/<modulo>/    plataforma
      modules/<chave>/      uma pasta por aplicação
    test/integration/<chave>/
  web/
    src/
      shell/                arranque, sessão, menu, seletor, registo de aplicações
      platform/             ecrãs da plataforma: perfil, família, definições, backup
      ui/                   design system, com Storybook
      lib/                  utilitários técnicos: cliente HTTP, formatação
      modules/<chave>/      ecrãs e componentes de cada aplicação
    e2e/<chave>/
  mcp-server/               um só servidor MCP
  backup-agent/
packages/
  i18n/                     textos; só entra em packages/ o que tem dois consumidores
```

Dentro de `modules/<chave>/` na API:

```
index.ts            única entrada pública
manifest.ts         chave, dependências, ligações opcionais, permissões, tarefas
<chave>.module.ts   módulo raiz NestJS
<modulo>/           módulos internos, em camadas na medida da complexidade
jobs/               tarefas em segundo plano da aplicação
links/<outra>/      integração opcional com outra aplicação
README.md
```

### 4. O que existe hoje também tem destino

As 38 pastas planas passam para a árvore acima. Classificação:

| Destino                 | Pastas atuais                                                                                                                                                                                                                                                     |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `platform/`             | `auth`, `oauth`, `people`, `instance`, `backup`, `maintenance`, `system`, `health`, `storage`, `http`, `config`, `prisma`, `cli`, `types`                                                                                                                         |
| `modules/finance/`      | `accounts`, `ledger`, `transactions`, `transfers`, `cards`, `benefit-cards`, `bills`, `budgets`, `categories`, `categorization`, `contracts`, `providers`, `recurring`, `refunds`, `imports`, `investments`, `exchange-rates`, `dashboard`, `reports`, `calendar` |
| `shared/`               | `shared` (fica)                                                                                                                                                                                                                                                   |
| A confirmar na execução | `attachments`, `documents`, `inbox`, `visibility`                                                                                                                                                                                                                 |

Na interface, `pages/` divide-se em `shell/`, `platform/` e `modules/finance/`. As
rotas da API do Financeiro passam a `/api/v1/finance/...`; a interface, o servidor MCP
e os scripts mudam no mesmo PR, por isso não é preciso uma versão nova da API. As
tabelas atuais passam de `public` para `core` e `finance`.

São movimentos mecânicos, sem mudança de comportamento, cada um num PR próprio, pela
ordem do ponto 11. Até lá, o código antigo fica onde está e **nada novo nasce fora da
árvore definitiva**.

### 5. Fronteiras

1. Outra aplicação só importa de `modules/<chave>/index.ts`.
2. Uma aplicação pode usar `platform/` e `shared/`. A plataforma e `shared/` nunca
   importam de uma aplicação. `shared/` não conhece NestJS nem Prisma.
3. Uma aplicação que precise de outra declara-o no `manifest.ts`. Não há dependências
   circulares. O Financeiro não depende de nenhuma aplicação.
4. A integração **opcional** entre duas aplicações vive na que depende, em
   `links/<outra>/`, e só corre se a outra estiver ativa.
5. Efeitos entre aplicações passam por eventos da plataforma (outbox do ADR-0011), não
   por chamadas diretas dentro da mesma transação.
6. Nenhuma aplicação lê nem escreve tabelas de outra. Chaves estrangeiras só dentro do
   próprio esquema e para `core`. Uma referência a um registo de outra aplicação
   guarda o identificador, sem chave estrangeira.
7. Toda a tabela privada tem `household_id`. Todo o acesso filtra por ele. Testes
   negativos de isolamento em cada aplicação.
8. Dentro de uma aplicação, os módulos podem importar-se entre si.
9. Na interface valem as mesmas regras: `modules/<chave>/` não importa de outra
   aplicação; `ui/` e `lib/` não importam de aplicações.

**Verificação.** As regras 1 a 4, 8 e 9 são declaradas no ESLint com
`eslint-plugin-boundaries` (dependência de desenvolvimento). A regra `../*/*/*` atual
é retirada. As violações que já existem ficam numa lista de exceções explícita, que
só pode encolher. Se o plugin não funcionar com o ESLint 10 do projeto, a mesma
verificação faz-se com um teste de arquitetura próprio. A regra 6 verifica-se com um
teste que lê o esquema do Prisma.

### 6. Dados

- Uma base PostgreSQL, um cliente Prisma, uma pasta de migrations, um backup
  ([ADR-0004](ADR-0004-postgresql.md), [ADR-0005](ADR-0005-prisma-orm.md)).
- **Um esquema PostgreSQL por aplicação**, mais `core` para a plataforma. O dono de
  cada tabela fica visível no nome, e desligar, exportar ou extrair uma aplicação
  passa a ser uma operação sobre um esquema.
- **Um ficheiro `.prisma` por aplicação.** Ninguém edita o ficheiro de outra.
- A relação inversa que o Prisma exige em `Household` é a única linha que uma
  aplicação acrescenta em `core.prisma`, uma por tabela com chave estrangeira para o
  agregado.
- Migrations só aditivas, com a chave no nome (`20270110120000_mail_accounts`).
- Verificado a 23/12/2026 com o Prisma 6.19.3: o `prisma validate` aceita vários
  ficheiros e vários esquemas, com um modelo em `mail` ligado a `Household`. **Não
  verificado:** que as migrations não mudam ao anotar os 57 modelos atuais com
  `@@schema("public")`, nem o efeito nos scripts de backup, restauro e atualização que
  contam tabelas em `public`. Essa prova é o primeiro passo do ponto 11.

### 7. Ativação e acesso

- Todo o código de todas as aplicações vai em cada versão. Não há instalação de código
  em tempo de execução.
- A ativação é um dado da plataforma (`platform/app-registry`): aplicações ativas por
  instância e por agregado, acesso por membro, aplicação inicial por utilizador.
- **O servidor decide.** Um guard da plataforma recusa `/api/v1/<chave>/` quando a
  aplicação não está ativa ou o membro não tem acesso. A interface só esconde o que o
  servidor já recusa. O worker não corre tarefas de uma aplicação desativada.
- Desativar não apaga dados. Uma preferência não concede permissões.
- A interface recebe da API a lista de aplicações disponíveis e carrega cada uma sob
  pedido, a partir de `shell/registry.ts`.

### 8. Tarefas em segundo plano e serviços externos

- Trabalho longo, agendado ou que fale com um serviço externo **nunca corre dentro de
  um pedido HTTP**. A aplicação declara a tarefa em `jobs/`; a plataforma
  (`platform/jobs`) guarda a fila em PostgreSQL e executa-a num processo worker,
  arrancado do mesmo código (`worker.ts`). Uma falha numa tarefa nunca reverte um
  lançamento financeiro.
- A biblioteca da fila é escolhida quando a primeira aplicação precisar, com justificação proporcional no PR.
- Credenciais de serviços externos (tokens OAuth, chaves) ficam em
  `platform/credentials`, cifradas, por agregado e por titular. Nenhuma aplicação
  guarda tokens nas suas tabelas, e nenhum token vai para os logs.
- Cada serviço externo fica atrás de uma porta, na infraestrutura da aplicação. A implementação de integrações dentro de uma tarefa atribuída é autónoma; operações externas sensíveis seguem o AGENTS.md.

### 9. Processos e pacotes

- Um processo novo em `apps/<nome>/` só nas condições do ADR-0001: dependências
  técnicas incompatíveis, isolamento operacional real, perfil de recursos muito
  diferente. O worker do ponto 8 cobre o caso comum sem criar outra aplicação do
  workspace.
- Não se cria um pacote do workspace por aplicação. `packages/` recebe só código com
  dois consumidores.
- Um só servidor MCP. As ferramentas de cada aplicação levam o prefixo da chave e
  respeitam a ativação.

### 10. Pontos de registo: uma linha por aplicação

| Ficheiro                         | O que se acrescenta                           |
| -------------------------------- | --------------------------------------------- |
| `apps/api/src/app.module.ts`     | o módulo raiz da aplicação                    |
| `apps/web/src/shell/registry.ts` | a chave e o carregamento sob pedido das rotas |
| `packages/i18n/src/index.ts`     | os dois ficheiros de textos                   |
| `apps/api/prisma/schema.prisma`  | o nome do esquema, na lista                   |
| `apps/api/prisma/core.prisma`    | a relação inversa em `Household`, por tabela  |

Sempre no fim da lista, sem reordenar.

### 11. Ordem de execução

Cada passo é um PR próprio. Os passos 1 a 4 são feitos por um só agente de cada vez,
porque tocam em ficheiros que todos usam.

1. **Dados:** ligar vários ficheiros e vários esquemas no Prisma, com prova de que as
   migrations e os ensaios de backup, restauro e atualização não mudam.
2. **Fronteiras:** regras de lint do ponto 5 e lista de exceções.
3. **Registo de aplicações:** manifesto, ativação, guard, `shell/registry.ts`, seletor
   (#29).
4. **Tarefas e credenciais:** quando a primeira aplicação precisar.
5. **Aplicações novas:** em paralelo; desenvolver desde já e integrar quando as dependências técnicas necessárias estiverem prontas. A sequência é orientação técnica, não um gate de aprovação.
6. **Financeiro e plataforma para a árvore definitiva:** pastas da API, pastas da
   interface, rotas e esquemas, um movimento por PR, numa janela com poucos PR
   abertos. Não bloqueia o passo 5.

### 12. O que uma aplicação entrega para existir

Chave reservada, `README.md`, `manifest.ts`, módulo raiz registado com uma rota
protegida, teste de isolamento, os dois ficheiros de textos e a entrada no registo da
interface.

## Alternativas consideradas

### Um repositório ou submódulo Git por aplicação

Recusada. A identidade, os dados, os textos e o backup são comuns. Quase todas as
alterações tocariam em dois repositórios, com um ponteiro a atualizar. É o custo que
o [ADR-0007](ADR-0007-pnpm-workspaces-monorepo.md) já recusou, multiplicado pelo
número de aplicações.

### Um pacote do workspace por aplicação

Recusada. Daria uma fronteira verificada pelo gestor de pacotes, mas cada pacote
traria `package.json`, `tsconfig`, configuração de testes e passo de build. O NestJS,
o cliente Prisma e a sessão são um só, por isso todos os pacotes dependeriam do mesmo
núcleo. A pasta com entrada pública e lint dá a mesma fronteira sem essa
configuração, e a passagem de pasta para pacote é mecânica se um dia for precisa.

### Microserviços, ou um processo por aplicação

Recusada, pelas razões do ADR-0001. O worker único resolve a necessidade real, que é
tirar o trabalho pesado dos pedidos HTTP.

### Micro-frontends

Recusada. Serve equipas com entregas independentes. Aqui há uma entrega e uma versão.
O carregamento sob pedido por aplicação dá o ganho de tamanho sem a infraestrutura.

### Prefixo nas tabelas, tudo em `public`

Recusada. É mais simples no primeiro dia, mas a posse dos dados fica só numa convenção
de nomes, e separar mais tarde obriga a mover tabelas já com dados de várias
aplicações. O esquema por aplicação custa o mesmo agora e fica resolvido.

### Uma base de dados por aplicação

Recusada. Perdem-se as transações locais e as chaves estrangeiras para o agregado, e o
backup passa a ter de coordenar várias bases.

### Aplicações instaláveis em tempo de execução, como no Odoo

Recusada. Carregar código dinâmico abre uma superfície de segurança e de testes que
este projeto não precisa. Do Odoo ficam o manifesto, as dependências declaradas e a
ligação opcional.

### Regra só para o que é novo, deixando o Financeiro plano

Recusada. Era a primeira versão deste ADR. Deixava duas convenções para sempre e um
guard de ativação com uma lista de exceções para o Financeiro. A organização só é
definitiva se o que existe também tiver destino.

## Consequências

### Positivas

- Saber a chave é saber onde estão o código, as tabelas, as rotas, os textos, os
  testes e as tarefas de uma aplicação.
- Um agente por aplicação trabalha em duas pastas e um ficheiro de esquema. Os
  conflitos reduzem-se a uma linha em cinco ficheiros.
- O seletor e o catálogo (#29, #30) assentam numa unidade que já existe: chave,
  prefixo de rota e esquema.
- As necessidades comuns das aplicações novas (tarefas, credenciais, serviços
  externos) resolvem-se uma vez, na plataforma.
- Desligar, exportar ou extrair uma aplicação é viável: pasta, rotas e esquema já
  estão separados.

### Negativas

- Há trabalho de plataforma antes da primeira funcionalidade: dados, fronteiras e
  registo de aplicações.
- Mover o Financeiro toca no código mais sensível, em centenas de importações, nas
  rotas e nos nomes das tabelas. Colide com os PR abertos nessa altura.
- Vários esquemas obrigam a rever os scripts de backup, restauro e atualização que
  assumem `public`.
- Uma dependência de desenvolvimento nova para o lint, e uma lista de exceções a
  reduzir.
- Um processo worker a mais para instalar, vigiar e incluir nos ensaios.
- Uma versão para tudo: não se publica uma aplicação sozinha.

### Riscos aceites

- **O período com duas convenções.** Entre a aceitação e o passo 6, o Financeiro está
  plano e o resto na árvore definitiva. Aceita-se, com a regra de que nada novo nasce
  fora da árvore.
- **A prova do passo 1 pode falhar.** Nesse caso os modelos novos entram em `public`
  com prefixo de tabela até haver solução, e este ADR é emendado nesse ponto. O resto
  não muda.
- **O movimento do Financeiro pode introduzir regressões.** Mitigação: só `git mv` e
  correção de importações, sem mudar comportamento, com a suíte completa e os ensaios
  de backup em cada PR.

## Quando reconsiderar

- Uma aplicação cumprir uma condição do ADR-0001: extrai-se essa aplicação. A regra
  não muda.
- Duas aplicações precisarem de ler dados uma da outra com frequência: a fronteira
  está no sítio errado, e as duas devem ser uma.
- O build ou os testes ficarem lentos de forma medida por causa do número de
  aplicações: rever pacotes por aplicação e ferramenta de grafo (ADR-0007).
- Haver aplicações escritas por terceiros: rever a instalação em tempo de execução.
- A lista de exceções do lint não encolher em seis meses: as fronteiras dentro do
  Financeiro precisam de decisão própria.

## Referências

- [ADR-0001](ADR-0001-modular-monolith.md), [ADR-0007](ADR-0007-pnpm-workspaces-monorepo.md),
  [ADR-0011](ADR-0011-postgres-outbox-worker.md), [ADR-0020](ADR-0020-access-control.md),
  [ADR-0035](ADR-0035-papeis-do-agregado.md), [ADR-0036](ADR-0036-textos-e-codigos-de-erro.md),
  [ADR-0044](ADR-0044-gestao-de-estado-no-frontend.md).
- [Backlog de ideias](../plans/23-ideias-backlog.md) (#4, #25, #26, #29, #30, #34) e
  [mapa de módulos e workers](../plans/24-mapa-de-modulos-e-workers.md).
- Shopify, [A Packwerk Retrospective](https://shopify.engineering/a-packwerk-retrospective).
- Odoo, [Module Manifests](https://www.odoo.com/documentation/19.0/developer/reference/backend/module.html).
- Nx, [Enforce Module Boundaries](https://nx.dev/docs/features/enforce-module-boundaries);
  [eslint-plugin-boundaries](https://github.com/javierbrea/eslint-plugin-boundaries).
- Prisma, [Schema location](https://www.prisma.io/docs/orm/prisma-schema/overview/location).
