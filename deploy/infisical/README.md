# Integração opcional com o Infisical (padrão do OnPromise)

Estes ficheiros são **modelos**. Não foram aplicados em nenhum servidor e não alteram nenhum serviço do OnPromise.
Antes de usar, comparar com a configuração em serviço do Agent dedicado (`infisical/agent-config/agent-config-traefik.yaml`
e `traefik.env.tmpl` no repositório OnPromise) e seguir as mesmas convenções.

Padrão: **Infisical → Infisical Agent (identidade `home-erp`) → `/srv/homelab/secrets/home-erp/.env` (root:root, 0600) → Docker Compose (`ENV_FILE`)**.

Passos (ação do proprietário, fora deste repositório):

1. No Infisical, criar o projeto/pasta `home-erp` (ambiente `prod`) com os segredos de `deploy/.env.example`:
   `POSTGRES_USER`, `POSTGRES_DB`, `POSTGRES_PASSWORD`, `DATABASE_URL`, `SESSION_SECRET`, `API_LOG_LEVEL`, `COOKIE_SECURE`, `CORS_ORIGINS`, `BACKUP_AGENT_TOKEN` (a API usa-o para falar com o serviço de backup) e `SYSTEM_INFO_TOKEN` (sem ele `/api/v1/system/version` responde 404).
   Criar também a sub-pasta `/home-erp/backup-agent` só com `POSTGRES_USER`, `POSTGRES_DB`, `POSTGRES_PASSWORD` e o **mesmo** `BACKUP_AGENT_TOKEN`: é o que o serviço de backup recebe (`home-erp-backup-agent.env.tmpl` → `backup-agent.env`). O serviço nunca vê `SESSION_SECRET` nem `DATABASE_URL`. A pasta principal não deve ser recursiva sobre a sub-pasta.
2. Criar uma **identidade de máquina `home-erp`** (Universal Auth) com leitura apenas dessa pasta.
3. Num host, criar `/srv/homelab/secrets/home-erp/` com dono e modo iguais aos de `/srv/homelab/secrets/traefik/` (root:root, 0700).
4. Um **Agent dedicado** (um Agent = uma identidade) com `agent-config-home-erp.yaml` e `home-erp.env.tmpl`.
5. Arrancar com `ENV_FILE=/srv/homelab/secrets/home-erp/.env BACKUP_AGENT_ENV_FILE=/srv/homelab/secrets/home-erp/backup-agent.env docker compose -f compose.prod.yaml up -d` (e usar as mesmas variáveis com `recover.sh`).

Os segredos do próprio Infisical (client id/secret do Agent) vivem só no host, fora do Git, das imagens e dos logs.

**Se o Infisical estiver indisponível:** o último `.env` renderizado continua em disco e a aplicação arranca com ele. Se o ficheiro também
se perdeu, recuperar de uma cópia dos segredos (exportação do Infisical ou Vaultwarden) ou gerar novos com `scripts/gen-secrets.sh` —
atenção: um `POSTGRES_PASSWORD` novo não altera a palavra-passe já gravada na base (ver `docs/operations/06-instalacao-producao.md`).
