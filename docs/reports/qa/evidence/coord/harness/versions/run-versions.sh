#!/usr/bin/env bash
SP=$SP
V=$SP/agents/coord/versions
export HOME_ERP_IMAGE=home-erp-local-qafix ENV_FILE=$SP/inst2/env/.env BACKUP_AGENT_ENV_FILE=$SP/inst2/env/.env.backup-agent
export COMPOSE_PROJECT_NAME=home-erp-testqafix2 WEB_PORT=18280
BASE=http://127.0.0.1:18280
cd $SP/src-fix2
dc(){ docker compose -p "$COMPOSE_PROJECT_NAME" -f deploy/compose.prod.yaml "$@"; }
waitup(){ for _ in $(seq 1 120); do curl -fsS -m1 "$BASE/api/v1/maintenance" >/dev/null 2>&1 && return 0; sleep 1; done; return 1; }
for t in 0.4.0-alpha.0 stable; do
  for i in api web backup-agent; do
    docker image inspect home-erp-local-qafix:$i-$t >/dev/null 2>&1 || { docker tag home-erp-local-qafix:$i-fix2-arm64 home-erp-local-qafix:$i-$t; echo "tagged $i-$t"; }
    [ "$(docker image inspect -f '{{.Id}}' home-erp-local-qafix:$i-$t)" = "$(docker image inspect -f '{{.Id}}' home-erp-local-qafix:$i-fix2-arm64)" ] || { echo "refused: $i-$t is not the fix2 arm64 image"; exit 2; }
  done
done
fresh(){ export HOME_ERP_VERSION=$1 BACKUP_HOST_DIR=$SP/inst2/backups-$2; mkdir -p "$BACKUP_HOST_DIR"; dc down -v >/dev/null 2>&1; dc up -d --wait --wait-timeout 300 >/dev/null 2>&1; waitup || { echo "stack did not start"; exit 3; }; echo "agent sees HOME_ERP_VERSION=$(dc exec -T backup-agent printenv HOME_ERP_VERSION) | project=$COMPOSE_PROJECT_NAME | load:$(uptime | sed -E 's/.*load averages?://')"; }

echo "######## A) full suite, installed version 0.4.0-alpha.0"
fresh 0.4.0-alpha.0 ver-a
node scripts/test-backup-restore.mjs $BASE > $V/suite-valid-version.txt 2>&1; echo "exit=$?"
sed -E $'s/\x1b\\[[0-9;]*m//g' $V/suite-valid-version.txt | grep -E 'FAIL|versão mais recente|verificações passaram' 
echo "######## B) end to end, control: installed 0.4.0-alpha.0"
fresh 0.4.0-alpha.0 ver-b
node $V/e2e.mjs $BASE $SP/src-fix2 | tee $V/e2e-valid.json
echo "######## C) end to end: installed 'stable' (a tag the release workflow publishes)"
fresh stable ver-c
node $V/e2e.mjs $BASE $SP/src-fix2 | tee $V/e2e-stable.json
dc down -v >/dev/null 2>&1
echo "cleanup: containers=[$(docker ps -a --format '{{.Names}}' | grep -E '^home-erp-testqafix2-' | tr '\n' ' ')] volumes=[$(docker volume ls -q | grep -E '^home-erp-testqafix2-' | tr '\n' ' ')] networks=[$(docker network ls --format '{{.Name}}' | grep -E '^home-erp-testqafix2' | tr '\n' ' ')]"
