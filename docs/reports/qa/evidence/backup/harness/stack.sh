# source me: . stack.sh <project> <port> [version]   -> exports the compose environment of an isolated QA stack
SP=$SP
A=$SP/agents/backup
export COMPOSE_PROJECT_NAME="$1" WEB_PORT="$2" HOME_ERP_VERSION="${3:-0.4.0-alpha.0}"
case "$COMPOSE_PROJECT_NAME" in home-erp-testqa*|home-erp-testupg*) ;; *) echo "refused project name" >&2; return 2 ;; esac
export HOME_ERP_IMAGE=home-erp-local-qa WEB_BIND=127.0.0.1
export ENV_FILE=$A/env/$1.env BACKUP_AGENT_ENV_FILE=$A/env/$1.agent.env BACKUP_HOST_DIR=$A/backups/$1
mkdir -p "$BACKUP_HOST_DIR" "$A/env"
[ -f "$ENV_FILE" ] || bash $A/src-head/deploy/scripts/gen-secrets.sh "$ENV_FILE" "$BACKUP_AGENT_ENV_FILE" >/dev/null
