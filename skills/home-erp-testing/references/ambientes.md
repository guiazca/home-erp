# Ambientes descartáveis, na prática

**Nunca produção. Só dados sintéticos.** Na fase de remediação, por ordem do
proprietário (27/11/2026), **não interferir com os dados de desenvolvimento
existentes**: o contentor `home-erp-postgres` e o volume
`home-erp-postgres-data` não se usam nem se alteram sem perguntar. A regra geral
sobre dados de desenvolvimento continua no [AGENTS.md](../../../AGENTS.md).

- **PostgreSQL:** contentor próprio com nome `home-erp-test-<tarefa>…`, porta só
  em `127.0.0.1`, de preferência com `--tmpfs`. A base de integração tem de acabar
  em `_it`; usar base nova e `prisma migrate deploy`.
- **Stack completa:** `deploy/compose.prod.yaml` com `deploy/compose.build.yaml`.
  ⚠️ **Exportar `COMPOSE_PROJECT_NAME=home-erp-test<sufixo>` (só letras e
  algarismos no sufixo) e usar o mesmo valor em `-p`.** Os guiões de `deploy/`
  (`lib.sh`, `recover.sh`) **ignoram o `-p`** e, sem a variável, assumem o projeto
  `home-erp`; o `recover.sh` **substitui a base e os ficheiros** desse projeto. Os
  nomes dos volumes também vêm da variável. Definir ainda `HOME_ERP_IMAGE` local (a
  omissão é o nome da imagem publicada), `HOME_ERP_VERSION`, ficheiros de ambiente
  próprios com segredos gerados, `WEB_BIND=127.0.0.1`, porta própria e
  `BACKUP_HOST_DIR` temporário. Confirmar com `docker compose … config` antes de
  arrancar.
- **Em paralelo:** cada agente com prefixo e portas próprios.
- **Limpeza:** `docker compose -p … down -v`; `docker rm -f -v`. **Verificar** com
  `docker ps -a`, `docker volume ls` e `docker network ls`, sem filtros, comparando
  com o estado anterior. Nunca `docker prune`.
- **Armadilha:** `restore-isolated.sh` no modo do anfitrião pode deixar um
  **volume anónimo com a base restaurada**: confirmar a origem e removê-lo.
- **Relógio:** deslocar só o relógio do JavaScript não muda o da base.
- **Browser:** usar o controlador sem rede de fundo da QA-001
  (`docs/reports/qa/evidence/coord/harness/browser-offline.mjs`).
- **Node:** o CI usa a 22. Sem Node 22 local, correr num contentor ou confiar no
  CI do PR, **dizendo qual**.
