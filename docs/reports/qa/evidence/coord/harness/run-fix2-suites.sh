#!/usr/bin/env bash
SP=$SP; C=$SP/agents/coord
export HOME_ERP_IMAGE=home-erp-local-qafix ENV_FILE=$SP/inst2/env/.env BACKUP_AGENT_ENV_FILE=$SP/inst2/env/.env.backup-agent
cd $SP/src-fix2
dc(){ docker compose -p "$COMPOSE_PROJECT_NAME" -f deploy/compose.prod.yaml "$@"; }
waitup(){ for _ in $(seq 1 120); do curl -fsS -m1 "$1/api/v1/maintenance" >/dev/null 2>&1 && return 0; sleep 1; done; return 1; }

echo "######## A) scripts/test-backup-restore.mjs on the fix2 stack (arm64)"
export COMPOSE_PROJECT_NAME=home-erp-testqafix2 HOME_ERP_VERSION=fix2-arm64 WEB_PORT=18280 BACKUP_HOST_DIR=$SP/inst2/backups
dc up -d --wait --wait-timeout 300 >/dev/null 2>&1; waitup http://127.0.0.1:18280
node scripts/test-backup-restore.mjs http://127.0.0.1:18280 > $C/validation/fix2-backup-restore.txt 2>&1; echo "exit=$?"; tail -3 $C/validation/fix2-backup-restore.txt; grep -c FAIL $C/validation/fix2-backup-restore.txt
dc down -v >/dev/null 2>&1

echo "######## B) scripts/test-upgrade.mjs 0.3.0 -> fix2 (arm64)"
for i in api web backup-agent; do docker tag home-erp-local-qa:$i-0.3.0 home-erp-local-qafix:$i-0.3.0; done
mkdir -p $SP/inst2/backups-upg
COMPOSE_PROJECT_NAME=home-erp-testupgqafix OLD_VERSION=0.3.0 NEW_VERSION=fix2-arm64 WEB_PORT=18285 BACKUP_HOST_DIR=$SP/inst2/backups-upg node scripts/test-upgrade.mjs > $C/validation/fix2-upgrade.txt 2>&1; echo "exit=$?"; tail -3 $C/validation/fix2-upgrade.txt; grep -E "FAIL" -A2 $C/validation/fix2-upgrade.txt | head -20
COMPOSE_PROJECT_NAME=home-erp-testupgqafix HOME_ERP_VERSION=fix2-arm64 BACKUP_HOST_DIR=$SP/inst2/backups-upg docker compose -p home-erp-testupgqafix -f deploy/compose.prod.yaml down -v >/dev/null 2>&1

echo "######## C) repository smoke suites through nginx on a fresh fix2 stack"
export COMPOSE_PROJECT_NAME=home-erp-testqafix2 HOME_ERP_VERSION=fix2-arm64 WEB_PORT=18280 BACKUP_HOST_DIR=$SP/inst2/backups
BASE=http://127.0.0.1:18280
: > $C/validation/fix2-smokes.txt
for s in smoke-test-people.mjs smoke-test.sh smoke-test-analysis.sh smoke-test-import.sh smoke-test-import-brazil.sh smoke-test-e2e-multicurrency.sh smoke-test-categorization.sh smoke-test-transfer-pairing.sh smoke-test-account-card-management.sh smoke-test-investments.sh smoke-test-benefit-cards.mjs smoke-test-null-patch.mjs smoke-test-contracts.mjs smoke-test-calendar.mjs smoke-test-refunds.mjs audit-functional.mjs smoke-test-isolation.mjs; do
  # one fresh database per suite: the people suite needs it, and it keeps the attempt limits apart
  dc down -v >/dev/null 2>&1; dc up -d --wait --wait-timeout 300 >/dev/null 2>&1; waitup $BASE
  case $s in *.sh) bash scripts/$s $BASE > $C/validation/smoke-$s.log 2>&1 ;; *) node scripts/$s $BASE > $C/validation/smoke-$s.log 2>&1 ;; esac
  rc=$?; echo "$s rc=$rc | $(grep -E 'passa|falha|passed|failed|verifica' $C/validation/smoke-$s.log | tail -1 | sed -E 's/\x1b\[[0-9;]*m//g')" | tee -a $C/validation/fix2-smokes.txt
done
dc down -v >/dev/null 2>&1; echo done
