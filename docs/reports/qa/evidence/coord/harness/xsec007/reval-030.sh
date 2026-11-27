#!/usr/bin/env bash
# QA-001: revalidate the SEC-001 containment (with the XSEC-007 rule) on a local 0.3.0 stack, following document 24.
SP=$SP
W=$SP/agents/coord/xsec007; V=$SP/agents/coord/validation
cd <repo>
M=$SP/inst030/deploy/mitigations/sec-001-0.3.0
for f in nginx.conf compose.yaml verify.sh; do git show fix/sec-001-body-parser:deploy/mitigations/sec-001-0.3.0/$f > $M/$f; done; chmod 644 $M/nginx.conf; chmod 755 $M/verify.sh
export COMPOSE_PROJECT_NAME=home-erp-testqafix HOME_ERP_IMAGE=home-erp-local-qa HOME_ERP_VERSION=0.3.0 WEB_PORT=18290 ENV_FILE=$SP/inst030/env/.env BACKUP_AGENT_ENV_FILE=$SP/inst030/env/.env.backup-agent BACKUP_HOST_DIR=$SP/inst030/backups-reval
mkdir -p $BACKUP_HOST_DIR
[ -z "$(docker volume ls -q | grep '^home-erp-testqafix-')" ] || { echo "refused: volumes of this project already exist"; exit 2; }
cd $SP/inst030/deploy
base(){ docker compose -p $COMPOSE_PROJECT_NAME -f compose.prod.yaml "$@"; }
cont(){ docker compose -p $COMPOSE_PROJECT_NAME -f compose.prod.yaml -f mitigations/sec-001-0.3.0/compose.yaml "$@"; }
B=http://127.0.0.1:18290
waitup(){ curl -fsS --retry 120 --retry-delay 1 --retry-all-errors -m 3 $B/api/v1/maintenance >/dev/null 2>&1; }
zero(){ r=$(curl -sS -m 5 -X POST -H 'Content-Type: application/json' -H 'Content-Encoding: 0' -d '{}' -w ' HTTP=%{http_code}' $B/api/v1/sec-001-probe); case "$r" in *"<center>nginx"*) who=nginx;; *) who="the API";; esac; echo "Content-Encoding: 0 -> ${r##*HTTP=}, answered by $who"; }
verify(){ ./mitigations/sec-001-0.3.0/verify.sh $B; echo "verify exit=$?"; }
api(){ cont ps -q api; }
echo "== 0.3.0 up, without containment"; base up -d --wait --wait-timeout 300 >/dev/null 2>&1; echo "up rc=$?"; waitup
verify; zero
before=$(api)
echo "== apply, as documented (web only)"; cont config --images | sort; cont up -d --no-deps web >/dev/null 2>&1; echo "apply rc=$?"; waitup
verify; zero
echo "api container unchanged: $([ "$(api)" = "$before" ] && echo yes || echo NO)"
echo "grep check from document 24: $(grep -c 'http_content_encoding != ""' mitigations/sec-001-0.3.0/nginx.conf) line(s) with != \"\" | inside the running web: $(docker exec $(cont ps -q web) grep -c 'http_content_encoding != ""' /etc/nginx/conf.d/default.conf)"
echo "== attacks through the contained proxy"; for i in $(seq 1 15); do node $SP/agents/security/repro/SEC-001.mjs $B | tail -1; done | sort | uniq -c
node $V/attack-all.mjs $B 5
echo "api restart count: $(docker inspect -f '{{.RestartCount}}' $(api))"
echo "== restart of web keeps it"; cont restart web >/dev/null 2>&1; waitup; verify; zero
echo "== legitimate API use"; (cd <repo> && node $V/legit.mjs $B)
echo "== browser through the containment, routes of 0.3.0 only"
mkdir -p $W/chrome-tmp $W/shots
ROUTES=($(git -C <repo> show v0.3.0:apps/web/src/App.tsx | grep -oE '<Route path="/[^"]*"' | sed -E 's/.*path="([^"]*)"/\1/' | grep -vx '/configuracoes'))
echo "routes taken from v0.3.0 App.tsx (redirect /configuracoes left out): ${#ROUTES[@]}"
TMPDIR=$W/chrome-tmp SHOTS=$W/shots node $W/ui-smoke-offline.mjs $B "${ROUTES[@]}"; echo "browser exit=$?"
echo "== login mitigation included (its own verify.sh; it does NOT show BKP-005)"; ./mitigations/xff-0.3.0/verify.sh $B 2>&1 | tail -1
echo "== revert, as documented"; base up -d --no-deps web >/dev/null 2>&1; waitup; verify
base down -v >/dev/null 2>&1
echo "cleanup: containers=[$(docker ps -a --format '{{.Names}}' | grep -E '^home-erp-testqafix-' | tr '\n' ' ')] volumes=[$(docker volume ls -q | grep -E '^home-erp-testqafix-' | tr '\n' ' ')] networks=[$(docker network ls --format '{{.Name}}' | grep -E '^home-erp-testqafix_' | tr '\n' ' ')]"
echo "my headless chrome left: $(ps -axo command | grep -F -- "--user-data-dir=$W/chrome-tmp" | grep -vc grep)"
