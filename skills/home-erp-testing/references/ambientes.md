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

**Mapa deste repositório** (verificado a 27/11/2026 com `docker compose config`
2.40.3 e pela leitura dos guiões; **reconfirmar**, porque muda):

| O que se corre | O que decide o alvo | Por omissão, e o perigo |
| --- | --- | --- |
| `docker compose` na raiz (`compose.yaml`), `pnpm db:up`, `db:down` | o ficheiro **fixa** contentor `home-erp-postgres`, volume `home-erp-postgres-data` e porta 5434 | **Nem `-p` nem `COMPOSE_PROJECT_NAME` isolam.** É o ambiente de desenvolvimento. É também o ficheiro usado quando se omite o `-f` na raiz |
| `docker compose -f deploy/compose.prod.yaml` | `-p` (prevalece) ou `COMPOSE_PROJECT_NAME`; definem projeto e volumes | `home-erp`, o do ERP; imagem publicada e versão antiga |
| `deploy/scripts/lib.sh`, `backup.sh`, `recover.sh` no anfitrião | **só** `COMPOSE_PROJECT_NAME`: montam o seu próprio `-p` | `home-erp`. O `recover.sh` **substitui a base e os ficheiros** |
| destino do `backup.sh` | `BACKUP_DIR` (**não** `BACKUP_HOST_DIR`, que é do Compose) | `<repo>/backups`; com `--prune` **apaga** aí |
| ficheiros de ambiente dos serviços | `ENV_FILE` e `BACKUP_AGENT_ENV_FILE` **exportados**; `--env-file` não os redireciona | `deploy/.env` e `deploy/.env.backup-agent`: podem ser reais, e o `config` mostraria os segredos |
| guiões do modo `direct` | `PGHOST`, `PGUSER`, `PGDATABASE`, `FILES_DIR` | o que estiver no ambiente |
| `scripts/smoke-test*`, `audit-functional.mjs` | o endereço passado como argumento | `http://127.0.0.1:3333`: com a API de desenvolvimento a correr, **escrevem na base de desenvolvimento** |
| `pnpm smoke <URL>` | são 16 guiões encadeados; o argumento **só chega ao último** | os outros 15 usam a omissão. Correr cada guião à parte |
| `pnpm test:e2e` | argumento ou `E2E_BASE` | `http://127.0.0.1:5173`, a web de desenvolvimento |
| `test-backup-restore.mjs` | verifica o projeto pela variável; o **endereço da API é à parte** | `http://127.0.0.1:18080`: pode ser outra *stack*. Muda a retenção e **restaura**: `BACKUP_HOST_DIR` novo e vazio. Não verifica imagem nem versão |
| integração | `TEST_DATABASE_URL` (tem de acabar em `_it`) | `prisma migrate deploy` usa **`DATABASE_URL`**: defini-la explicitamente, ou pode usar a do `.env` |
| `pnpm db:migrate`, `db:reset`, `db:seed` | a `DATABASE_URL` em vigor | a base de desenvolvimento |

Para uma *stack* de teste: `-f deploy/compose.prod.yaml` **sempre**, incluindo no
`down -v`; **exportar `COMPOSE_PROJECT_NAME=home-erp-test<sufixo>`** (sufixo só com
letras e algarismos) **e passar o mesmo valor em `-p`**; exportar `ENV_FILE` e
`BACKUP_AGENT_ENV_FILE`.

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
- `restore-isolated.sh` no modo do anfitrião pode deixar um **volume anónimo com a
  base restaurada**.
- Deslocar só o relógio do JavaScript não muda o da base.
- Browser: usar o controlador sem rede de fundo da QA-001
  (`docs/reports/qa/evidence/coord/harness/browser-offline.mjs`).
- O CI usa Node 22. Sem Node 22 local, correr num contentor ou confiar no CI do PR,
  **dizendo qual**.
