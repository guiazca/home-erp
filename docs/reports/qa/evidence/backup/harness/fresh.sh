# usage (after sourcing stack.sh): fresh   -> down -v + up of THIS isolated project, empty backups dir
fresh() {
  case "$COMPOSE_PROJECT_NAME" in home-erp-testqa*|home-erp-testupg*) ;; *) return 2 ;; esac
  (cd $A/src-head && docker compose -p "$COMPOSE_PROJECT_NAME" -f deploy/compose.prod.yaml down -v >/dev/null 2>&1; rm -rf "$BACKUP_HOST_DIR"; mkdir -p "$BACKUP_HOST_DIR"; docker compose -p "$COMPOSE_PROJECT_NAME" -f deploy/compose.prod.yaml up -d --wait --wait-timeout 200 >/dev/null 2>&1 || return 1)
  for _ in $(seq 1 60); do curl -sf "http://127.0.0.1:$WEB_PORT/api/v1/instance/public" >/dev/null && return 0; sleep 1; done; return 1
}
