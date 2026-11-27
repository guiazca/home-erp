# Ambientes descartáveis, na prática

**Nunca** o contentor `home-erp-postgres` nem o volume `home-erp-postgres-data`
sem perguntar. Nunca produção. Só dados sintéticos.

- **PostgreSQL:** contentor próprio com nome `home-erp-test-<tarefa>…`, porta só
  em `127.0.0.1`, de preferência com `--tmpfs`. A base de integração tem de acabar
  em `_it`; usar base nova e `prisma migrate deploy`.
- **Stack completa:** `deploy/compose.prod.yaml` com `deploy/compose.build.yaml`,
  **sempre com `-p home-erp-test…`** (sem `-p`, o projeto é o do ERP). Ficheiros de
  ambiente próprios com segredos gerados, `WEB_BIND=127.0.0.1`, porta própria,
  `BACKUP_HOST_DIR` temporário e `HOME_ERP_VERSION` definida.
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
