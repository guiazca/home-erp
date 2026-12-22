# Ambientes descartáveis: procedimento seguro

**Nunca produção. Só dados sintéticos.** O que se pode apagar está no
[AGENTS.md](../../../AGENTS.md). Na fase de remediação, por ordem do proprietário
de 27/11/2026 (dada em conversa; no repositório consta só a regra de perguntar, no
[Standard §13](../../../docs/engineering/01-engineering-standard.md) e na decisão
pendente DE-15), **não interferir com os dados de desenvolvimento existentes**: o
contentor `home-erp-postgres` e o volume `home-erp-postgres-data` não se usam nem
se alteram sem perguntar.

Um comando copiado não é seguro por si. Seguir os passos, nesta ordem.

## 1. Descobrir quem decide o alvo
**Nunca assumir que um parâmetro de isolamento é respeitado.** Ler cada guião que
se vai correr, e os que ele chama: que variáveis, opções e argumentos usa, **com
que valor por omissão**, e se constrói os seus próprios comandos. O que se passa a
uma ferramenta não chega necessariamente à seguinte.

**Sem alvo externo** (não precisam de base, API nem Docker; correm só sobre o
código): `pnpm build`, `pnpm lint`, `pnpm lint:fix`, `pnpm typecheck`,
`pnpm test`, `pnpm test:release`, `pnpm release:check`, `pnpm secret-scan`,
`pnpm db:generate`, `pnpm check:quick`, `pnpm format`, `pnpm format:check` e `pnpm hooks:install` (este último só define o caminho dos hooks do git local). **Tudo o que não esteja nesta lista não é
seguro por omissão**, incluindo o que não aparece no mapa: voltar ao passo 1.

**Mapa deste repositório** (verificado a 27/11/2026: linhas do Compose com
`docker compose config` 2.40.3, o resto **por leitura** dos guiões, sem os
executar; **reconfirmar**, porque muda):

| O que se corre | O que decide o alvo | Por omissão, e o perigo |
| --- | --- | --- |
| `docker compose` na raiz (`compose.yaml`), `pnpm db:up`, `pnpm db:down` | o ficheiro **fixa** contentor `home-erp-postgres`, volume `home-erp-postgres-data` e porta 5434 | **Nem `-p` nem `COMPOSE_PROJECT_NAME` isolam.** É o ambiente de desenvolvimento. É também o ficheiro usado quando se omite o `-f` na raiz |
| `docker compose -f deploy/compose.prod.yaml` | `-p` (prevalece) ou `COMPOSE_PROJECT_NAME`; definem projeto e volumes | `home-erp`, o do ERP; imagem publicada e versão antiga |
| `deploy/scripts/lib.sh`, `backup.sh`, `recover.sh` no anfitrião | **só** `COMPOSE_PROJECT_NAME`: montam o seu próprio `-p` | `home-erp`. O `recover.sh` **substitui a base e os ficheiros** |
| destino do `backup.sh` | `BACKUP_DIR` (**não** `BACKUP_HOST_DIR`, que é do Compose) | `<repo>/backups`; com `--prune` **apaga** aí |
| ficheiros de ambiente dos serviços | `ENV_FILE` e `BACKUP_AGENT_ENV_FILE` **exportados**; `--env-file` não os redireciona | `deploy/.env` e `deploy/.env.backup-agent`: podem ser reais, e o `config` mostraria os segredos |
| guiões do modo `direct` | `PGHOST`, `PGUSER`, `PGDATABASE`, `FILES_DIR` | o que estiver no ambiente |
| `scripts/smoke-test*`, `audit-functional.mjs` | o endereço passado como argumento | `http://127.0.0.1:3333`: com a API de desenvolvimento a correr, **escrevem na base de desenvolvimento** |
| `pnpm smoke <URL>` | são 16 guiões encadeados; o argumento **só chega ao último** | os outros 15 usam a omissão. Correr cada guião à parte |
| `pnpm test:e2e` | argumento ou `E2E_BASE` escolhem **a web, não a base**. Quem decide a base é a API atrás do *proxy* do Vite: `VITE_API_URL` | `http://127.0.0.1:5173` e *proxy* para a API de desenvolvimento (`:3333`). `VITE_API_URL` tem de estar no **processo do Vite** (`pnpm dev:web`) **antes de arrancar**; posta no comando do e2e não tem efeito e não redireciona um Vite já a correr. Confirmar a `DATABASE_URL` **dessa API**. O [guia do e2e](../../../scripts/e2e/README.md) manda criar a base **dentro de `home-erp-postgres`**: na remediação, não seguir sem perguntar |
| `pnpm dev`, `pnpm dev:api`, `pnpm dev:web`, `pnpm db:studio` | a API lê o `.env`; o *proxy* do Vite lê só o ambiente do processo (`VITE_API_URL`); a porta da web vem de `WEB_PORT` | a API e a base de desenvolvimento |
| `pnpm smoke:isolation` | o endereço passado | `:3333`, como os outros smokes |
| `pnpm check:full` | termina em `pnpm smoke` | `:3333`, e um endereço acrescentado só chega ao último guião |
| `pnpm setup` | corre `db:up`, `db:migrate` e `db:seed` | o ambiente de desenvolvimento |
| `test-backup-restore.mjs` | verifica o projeto pela variável; o **endereço da API é à parte** | `http://127.0.0.1:18080`: pode ser outra *stack*. Muda a retenção e **restaura**: `BACKUP_HOST_DIR` novo e vazio. Não verifica imagem nem versão |
| integração | `TEST_DATABASE_URL` (tem de acabar em `_it`) | `prisma migrate deploy` usa **`DATABASE_URL`**: defini-la explicitamente, ou pode usar a do `.env` |
| `pnpm db:migrate`, `pnpm db:reset`, `pnpm db:seed` | a `DATABASE_URL` em vigor | a base de desenvolvimento; `db:reset` **apaga-a** |
| `test-backup-consistency.mjs` | cria os seus próprios contentores e rede `home-erp-test-bkc…`, em *loopback*, e monta os guiões do *checkout* | autónomo; constrói a imagem do agente (ou usa `AGENT_IMAGE`); corre `prisma migrate deploy` com a sua própria `DATABASE_URL`; verifica a limpeza |
| `test-restore-recovery.mjs` | cria os seus próprios contentores e rede `home-erp-test-rrc…`, em *loopback*, e monta os guiões do *checkout* | autónomo; constrói a imagem do agente (ou usa `AGENT_IMAGE`); corre `prisma migrate deploy` com a sua própria `DATABASE_URL`; apaga e renomeia bases **dentro do PostgreSQL que cria**; verifica a limpeza |
| `test-boot-guard.mjs` | cria os seus próprios contentores, rede e volumes `home-erp-test-boot…`, sem portas publicadas | autónomo; constrói a imagem da API (ou usa `API_IMAGE`); apaga e renomeia bases **dentro do PostgreSQL que cria**; verifica a limpeza |
| `test-restore-cleanup.mjs` | cria contentores e volumes `home-erp-test-rcl…`, um volume anónimo próprio e um contentor com nome semelhante ao de um ensaio | autónomo; **compara a lista completa**: correr sozinho. Só apaga o que criou e o que viu pertencer ao ensaio; o resto apenas reporta |
| `test-upgrade.mjs` | exige projeto `home-erp-testupg…` e recusa se o volume da base já existir; a porta vem de `WEB_PORT` | `18095`. Não exige imagem local nem `BACKUP_AGENT_ENV_FILE`; restaura e substitui bases |
| `test-registration.mjs` | contentor `he-test-registration-pg` e portas 5441 e 3398 **fixos** | faz `docker rm -f` desse nome no início e no fim **sem confirmar de quem é**: não correr com outra equipa a usá-lo |
| qualquer `docker` | `DOCKER_HOST` e o contexto ativo escolhem **a máquina** | confirmar `docker context show` e que `DOCKER_HOST` está vazio ou é local |

Para uma *stack* de teste: `-f deploy/compose.prod.yaml` **sempre**, incluindo no
`down -v`; **exportar `COMPOSE_PROJECT_NAME=home-erp-test<sufixo>`** (sufixo só com
letras e algarismos) **e passar o mesmo valor em `-p`**; e exportar `ENV_FILE`,
`BACKUP_AGENT_ENV_FILE`, `HOME_ERP_IMAGE` (local), `HOME_ERP_VERSION` e
`BACKUP_HOST_DIR` (novo e vazio) **em cada comando seguinte**, incluindo o
`recover.sh`. `HOME_ERP_VERSION` **não tem valor por omissão**: sem ela o Compose
recusa-se a arrancar (BKP-014). `HOME_ERP_IMAGE` tem a omissão `guiazca/home-erp`;
`BACKUP_HOST_DIR` tem a omissão `/srv/backups/home-erp`.

As variáveis podem **não sobreviver entre chamadas** de um agente: defini-las e
confirmá-las no **mesmo comando** que age.

## 2. Resolver a configuração efetiva sem agir
Com as mesmas variáveis e ficheiros que se vão usar, `docker compose … config` e
ler **projeto, volumes, imagens, montagens e portas**. Não publicar a saída: pode
conter segredos. Num guião sem modo de ensaio, a resolução é a **leitura** das
linhas que escolhem o alvo; não se experimenta num alvo duvidoso para ver o que
faz.

## 3. Inventariar antes
`docker ps -a`, `docker volume ls` e `docker network ls`, **sem filtros**; que
bases e portas estão em uso; outros agentes a trabalhar.

## 4. Confirmar o alvo antes de cada operação destrutiva
Vale para `down -v`, `rm`, `DROP`, restauro, *reset*, limpeza de pastas. Escrever,
para cada recurso: **anfitrião, ligação, base, volume, projeto, caminho**, e como
se sabe que é descartável **e meu** (criado nesta tarefa: nome, hora de criação,
quem o usa). **Se algum for desconhecido, partilhado ou igual ao valor por
omissão, parar e perguntar.** Uma variável vazia pode transformar um alvo de teste
no real: exigir que esteja definida.

## 5. Agir com o mínimo alcance
Nomear o recurso. Nunca `docker prune` nem expressões que apanhem o que não se
criou.

## 6. Verificar depois
Repetir o inventário e **comparar com o do passo 3**. Um recurso novo que sobre
(incluindo volumes anónimos) só se apaga depois de confirmada a origem. Só então
dizer que a limpeza está feita.

## Montagem
- **PostgreSQL:** contentor próprio `home-erp-test-<tarefa>…`, porta só em
  `127.0.0.1`, de preferência com `--tmpfs`. A base de integração acaba em `_it`;
  base nova e `prisma migrate deploy`.
- **Stack completa:** `deploy/compose.prod.yaml` com `deploy/compose.build.yaml`;
  `HOME_ERP_IMAGE` local, `HOME_ERP_VERSION`, ficheiros de ambiente próprios com
  segredos gerados, `WEB_BIND=127.0.0.1`, porta própria e `BACKUP_HOST_DIR`
  temporário.
- **Em paralelo:** cada agente com prefixo e portas próprios, e sem medições de
  tempo enquanto outro carrega a máquina.
- **Limpeza:** `docker compose -p <o mesmo> -f deploy/compose.prod.yaml down -v`, com as mesmas variáveis; `docker rm -f -v` só em contentores próprios.

## Armadilhas já vistas
- Um contentor com volume declarado pela imagem (como o PostgreSQL) removido com
  `docker rm -f` **sem `-v`** deixa o volume, com os dados. Aconteceu no ensaio de
  restauro no modo do anfitrião (corrigido; conjuntos anteriores à correção podem
  ter deixado volumes anónimos, a identificar antes de apagar).
- Deslocar só o relógio do JavaScript não muda o da base.
- Browser: usar o controlador sem rede de fundo da QA-001
  (`docs/reports/qa/evidence/coord/harness/browser-offline.mjs`).
- O CI usa Node 22. Sem Node 22 local, correr num contentor ou confiar no CI do PR,
  **dizendo qual**.
