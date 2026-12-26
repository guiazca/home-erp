# ADR-0060 — Instalar um módulo é ativá-lo: todo o código vai na versão, o Financeiro incluído

| Campo               | Valor                                                                                                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Estado**          | Proposto (26/12/2026, revisto no mesmo dia). Não aceite. Nenhum código foi escrito a partir desta proposta.                                                                                        |
| **Data**            | 2026-12-26                                                                                                                                                                                         |
| **Gate**            | Fora de Gate (arquitetura transversal, fronteira de autorização)                                                                                                                                   |
| **Aprovador**       | — (pedido do proprietário a 26/12/2026: desenhar como se instalam módulos, antes de escrever código, com o Financeiro tratado como um módulo)                                                      |
| **Substitui**       | Nada. Concretiza a secção 7 de [ADR-0052](ADR-0052-estrutura-multi-aplicacoes.md) e acrescenta o ciclo de instalação. A primeira versão desta proposta substituía essa secção; a revisão retira-o. |
| **Substituído por** | —                                                                                                                                                                                                  |

Neste documento, «módulo» é o que o ADR-0052 chama **aplicação**: Financeiro, Central de
e-mails, Seguidor de preços, Monitor de jogos, Downloader de vídeos.

## Contexto

O proprietário quer instalar módulos a partir do sistema principal, e quer que o
Financeiro seja um módulo como os outros. Decidiu a 24/12/2026 que só o owner da
instalação instala módulos.

A primeira versão desta proposta desenhava uma imagem Docker por módulo, obtida por um
instalador no host. Verificada contra a `main` (`4a7496c5`), essa ideia não funciona
com o sistema que existe:

- **Um módulo não é um processo.** `apps/api/src/app.module.ts` importa os módulos
  NestJS de todas as aplicações para um só processo. Há uma imagem `api` e uma imagem
  `web` (`deploy/compose.prod.yaml`). Uma imagem de módulo não tem onde ligar-se.
- **Há um só cliente Prisma.** `schema.prisma` lista os seis esquemas (`core`,
  `finance`, `price_tracking`, `game_deals`, `mail`, `video_downloads`) e o cliente é
  gerado na construção da imagem a partir de todos os ficheiros `.prisma`.
- **Há uma só história de migrations.** As 56 migrations de todas as aplicações estão
  numa pasta, intercaladas por data, e `deploy/api-entrypoint.sh` aplica-as todas com
  `prisma migrate deploy` no arranque. Não há migrations «de um módulo» para aplicar à
  parte.
- **Há um só bundle da interface.** `apps/web/src/App.tsx` importa as páginas de forma
  estática. Não há carregamento sob pedido.

Instalar código em tempo de execução exigiria transformar cada módulo num serviço
próprio, com encaminhamento de pedidos, sessão partilhada e interface dividida. É o
contrário do monólito modular de [ADR-0001](ADR-0001-modular-monolith.md) e de ADR-0052.

### O que prende a plataforma ao Financeiro hoje

Verificado na `main`. O código da plataforma não importa ficheiros do Financeiro, mas
depende dele nestes pontos:

| Onde                                                       | O que faz                                                                                              |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `apps/api/src/platform/auth/auth.service.ts` (registo)     | Cria as categorias por omissão do Financeiro ao criar um agregado                                      |
| `apps/api/src/platform/visibility/holder-visibility.ts`    | Lê contas e lançamentos do Financeiro                                                                  |
| `apps/api/src/platform/attachments/attachments.service.ts` | Lê contratos e faturas; `core.attachments` tem colunas com chave estrangeira para tabelas de `finance` |
| `apps/api/src/platform/people/start-pages.ts`              | As dez páginas iniciais possíveis são todas do Financeiro; `/` é o painel do Financeiro                |
| `apps/web/src/platform/modules/navigation.ts`              | O registo do menu é da plataforma, mas quase todas as entradas são do Financeiro                       |
| `apps/web/src/App.tsx`                                     | Importa 19 páginas do Financeiro e pede `/finance/inbox/counts` em cada arranque                       |
| `apps/api/src/platform/app-registry/`                      | Só tem um README. Não há tabela, guard nem rotas de ativação                                           |

Outros factos: `game-deals` ainda não está ligado em `app.module.ts`; `price-tracking`
tem rota na interface mas não tem entrada no menu; `video-downloads` precisa do
programa `yt-dlp`, que não está na imagem.

**Não verificado:** as ferramentas do servidor MCP (`apps/mcp-server/src/tools.ts`) e os
scripts de backup e restauro face a módulos desativados. Nada foi executado; a análise é
de leitura do código.

## Decisão

**Proposta.** Todo o código de todos os módulos continua a ir em cada versão
(ADR-0052, secção 7). **Instalar** um módulo é uma operação de dados feita pelo owner
da instalação: regista o módulo como instalado, corre a sua preparação inicial e passa
a permitir as suas rotas, tarefas e ecrãs. O Financeiro segue a mesma regra.

### 1. Ciclo de vida

```
disponível → instalado (ativo) ⇄ desativado
```

- **Disponível:** o módulo vem na versão, as tabelas existem vazias, as rotas respondem
  «módulo não instalado».
- **Instalar:** só o administrador da instância, decidido no servidor. Numa transação:
  grava o estado, corre a preparação do módulo (por exemplo, as categorias por omissão
  do Financeiro) e grava um evento de auditoria.
- **Desativar:** recusa as rotas e para as tarefas. Não apaga dados. Voltar a ativar
  repõe tudo como estava.
- **Apagar dados de um módulo:** fora desta proposta. Exige decisão própria, com backup
  confirmado.
- **Atualizar:** é atualizar o sistema, como hoje. Não há versões por módulo.

O estado fica numa tabela de `core` (uma linha por módulo e por instância). A ativação
por agregado e o acesso por membro, previstos no ADR-0052, ficam para depois; nada aqui
os impede.

### 2. Manifesto em código

Cada módulo declara-se em `apps/api/src/modules/<chave>/manifest.ts`, como o ADR-0052
já prevê. É código revisto e testado, não um ficheiro lido de fora:

```ts
export const manifest = {
  key: 'finance',
  dependsOn: [], // chaves de que precisa; sem ciclos
  optionalLinks: [], // integrações que só correm se o outro módulo estiver ativo
  routes: '/api/v1/finance',
  menu: [{ id: 'accounts', path: '/contas', group: 'money', access: 'read' }],
  startPages: [{ path: '/contas', access: 'read' }],
  jobs: [],
  requires: [], // programas ou serviços externos, por exemplo 'yt-dlp'
  onInstall: seedDefaultCategories, // preparação inicial, idempotente
} as const;
```

Um teste de arquitetura verifica que a chave é única, que as dependências existem e não
têm ciclos, e que cada rota do módulo começa pelo seu prefixo.

### 3. O servidor decide

- Um guard da plataforma recusa `/api/v1/<chave>/...` quando o módulo não está ativo,
  com um código de erro do catálogo.
- As tarefas em segundo plano de um módulo desativado não correm.
- `GET /api/v1/apps` devolve os módulos e o seu estado. Instalar e desativar são rotas
  só para o administrador da instância.
- A interface monta o menu e as páginas iniciais a partir dessa resposta e só esconde o
  que o servidor já recusa. As páginas de cada módulo passam a carregar sob pedido.
- Não se cria nenhum papel novo. `ADMIN` não volta (ADR-0035).

### 4. O Financeiro como módulo

Para o Financeiro poder estar desativado, os pontos da tabela acima mudam assim:

1. As categorias por omissão saem do registo e passam para a preparação do Financeiro.
2. `holder-visibility` passa para dentro do Financeiro, que é quem a usa.
3. As páginas iniciais e as entradas do menu passam a vir dos manifestos dos módulos
   ativos, em vez de listas fixas na plataforma.
4. A plataforma ganha um ecrã inicial próprio, para quando o Financeiro não está
   ativo. O pedido `/finance/inbox/counts` só é feito com o Financeiro ativo.
5. Os anexos ficam como estão. As colunas com chave estrangeira para `finance`
   continuam válidas, porque as tabelas existem sempre. A arrumação dos anexos é a
   questão «a confirmar» do ADR-0052 e não bloqueia esta proposta.

**Instalações existentes:** a migration que cria a tabela de estado marca o Financeiro
como instalado em todas as instâncias que já têm agregados. Nada muda para quem já usa
o sistema.

### 5. Programas e serviços externos

Um módulo que precise de algo fora do processo (por exemplo o `yt-dlp` do Downloader de
vídeos) declara-o em `requires`. O sistema verifica se está disponível e, se não
estiver, recusa a instalação com uma mensagem clara. Pôr esse programa ou contentor a
correr é uma operação do owner no host, documentada, fora da aplicação. A API não
controla o Docker nem executa comandos de instalação.

### 6. Ecrã inicial e menu por módulo

Pedido do proprietário a 26/12/2026: não misturar todos os módulos num só menu.

- `/` é o **ecrã inicial**: um quadrado por módulo ativo que tenha ecrãs, com o símbolo
  do módulo. Um clique entra nele.
- **Dentro de um módulo, o menu mostra só esse módulo**, mais a volta ao ecrã inicial.
  As páginas da plataforma (família, perfil, configurações) têm o seu próprio menu.
- Instalar, ativar e desativar ficam no ecrã inicial, numa secção que só o
  administrador da instância vê.
- Nenhum módulo é dono de `/`. O painel do Financeiro passa para `/financeiro`.
- **Cada pessoa escolhe a sua página inicial** no perfil. Sem escolha, fica no ecrã
  inicial. Uma página de um módulo desativado não é aberta.
- Desativar um módulo vale para toda a instalação e é só do administrador. Esconder
  uma entrada do próprio menu continua a ser uma escolha de cada pessoa.

## Como funcionaria

1. Instalação nova: o owner regista-se e vê o ecrã inicial, sem quadrados, e a secção
   de gestão com tudo como «disponível».
2. O owner instala o Financeiro. O servidor confirma que é o administrador da
   instância, cria as categorias por omissão, grava o estado e a auditoria.
3. O ecrã inicial ganha o quadrado do Financeiro e as rotas `/api/v1/finance/...`
   passam a responder. Quem entra vê só o menu do Financeiro.
4. Um membro sem ser o owner não vê o botão e, se chamar a rota, recebe recusa.
5. O owner desativa o Seguidor de preços: o quadrado desaparece, as rotas recusam e as
   tarefas param. Os dados ficam. Reativar repõe o módulo.

## Alternativas consideradas

### Alternativa A — Uma imagem por módulo, com instalador no host (primeira versão desta proposta)

Recusada. Não encaixa em nenhuma das quatro peças únicas descritas no Contexto. Para
funcionar, cada módulo teria de ser um serviço, com base de dados, sessão e interface
próprias. É demasiada complexidade para uma só pessoa manter e contradiz ADR-0001.

### Alternativa B — Carregar código de módulos em tempo de execução

Recusada. O código entraria no processo sem passar pela revisão e pelos testes do
repositório, incluindo os testes de isolamento entre agregados.

### Alternativa C — Construir uma imagem diferente por combinação de módulos

Recusada. Multiplica as versões a testar e a publicar, e instalar um módulo passaria a
exigir trocar de imagem.

## Consequências

### Positivas

- O owner instala e desativa módulos pela interface, sem tocar no host.
- A aplicação não ganha poderes sobre o Docker. A razão de risco da decisão de 24/12
  desaparece; a restrição ao owner mantém-se como regra de autorização.
- Não muda o deploy, o backup nem a forma de atualizar.
- Um erro num módulo desativado não chega ao utilizador, porque as rotas recusam.

### Negativas

- Um módulo novo só chega com uma versão nova do sistema. Não há módulos de terceiros.
- As tabelas de módulos não instalados existem vazias na base de dados.
- Tornar o Financeiro desativável é trabalho real em código que hoje funciona (os
  quatro primeiros pontos da secção 4), com risco de regressão no registo e no menu.

## Melhorias ao sistema que esta proposta pede

O proprietário pediu a 26/12/2026 que se avaliasse se o sistema deve melhorar para
suportar isto. A verificação na `main` aponta três grupos.

### Necessárias para a proposta funcionar

1. **Uma só fonte para menu e páginas iniciais.** Hoje há duas listas que têm de
   concordar: `start-pages.ts` no servidor e `navigation.ts` na interface, guardadas
   por um teste. Com os manifestos passa a haver uma, no servidor.
2. **Entrada pública e manifesto em todos os módulos.** `finance` e `game-deals` não
   têm `index.ts`; nenhum módulo tem `manifest.ts`.
3. **A fronteira de dados não é verificada.** O ESLint proíbe a plataforma de importar
   ficheiros de `modules/`, mas não impede a plataforma de ler tabelas do Financeiro
   pelo Prisma, e é isso que acontece em três ficheiros. Falta o teste que o ADR-0052
   previa para a regra 6, ou a regra fica só no papel.
4. **A interface não tem `shell/`.** O ADR-0052 previa-o; hoje `App.tsx` tem a sessão,
   o menu e todas as rotas. Sem separar isso, o menu por módulo e o carregamento sob
   pedido não têm onde viver.

### Recomendadas, porque os módulos novos dependem delas

5. **Não existe processo worker.** A fila em PostgreSQL existe
   (`platform/jobs/postgres-job-queue.ts`), mas só o Seguidor de preços a usa, e as
   tarefas periódicas correm com `setInterval` dentro do processo da API. Quatro dos
   cinco módulos precisam de tarefas agendadas. Enquanto correrem na API, uma tarefa
   pesada de um módulo atrasa os pedidos de todos, e «parar as tarefas de um módulo
   desativado» tem de ser feito em vários sítios em vez de um. A entrada `worker.ts`
   do ADR-0052 deve existir antes de haver mais tarefas.
6. **Verificação de requisitos externos.** O `yt-dlp` não está na imagem. Sem uma
   verificação ao instalar, o módulo instala-se e falha só ao primeiro uso.
7. **`apps/web/src/lib/api.ts` mistura tudo.** Tem 59 tipos exportados, a maior parte
   do Financeiro, num ficheiro que devia ser só o cliente HTTP. Cada módulo deve ter os
   seus tipos na sua pasta, para o bundle e as fronteiras fazerem sentido.

### Que não recomendo agora

- **Separar módulos em serviços ou em repositórios.** Resolve um problema que este
  projeto não tem e cria vários que uma só pessoa não mantém.
- **Mover as colunas de anexos para fora de `core`.** É arrumação, não bloqueia nada e
  mexe em dados reais.
- **Versões independentes por módulo.** Só faria sentido com módulos de terceiros.

## Plano de implementação (não iniciado)

Cada passo é um PR próprio, depois de a proposta ser aceite:

1. Tabela de estado em `core`, com o Financeiro marcado como instalado nas instâncias
   existentes; rotas de leitura, instalação e desativação; testes de permissões.
2. Guard por prefixo de rota, com testes negativos para cada módulo.
3. `manifest.ts` por módulo e teste de arquitetura.
4. Menu, páginas iniciais e carregamento sob pedido a partir dos manifestos; ecrã
   «Módulos»; ecrã inicial da plataforma.
5. Preparação do Financeiro fora do registo, e `holder-visibility` dentro do
   Financeiro.
6. Verificar o servidor MCP e os scripts de backup com módulos desativados.
7. Entrada `worker.ts` e passagem das tarefas periódicas para a fila (melhoria 5).

Os passos 1 a 4 dão ao owner o ecrã de módulos. O passo 5 é o que torna o Financeiro
desativável. Os passos 6 e 7 podem seguir em paralelo.

## Perguntas abertas para o proprietário

1. Aceita que «instalar» seja ativar código que já vem na versão, sem módulos de
   terceiros?
2. Uma instalação nova começa sem nenhum módulo, ou com o Financeiro já instalado?
3. A instalação é por instância (proposto) ou por agregado?
4. O estado de ADR-0052 diz «Proposto», mas a sua estrutura já está na `main`. Está
   aceite?
