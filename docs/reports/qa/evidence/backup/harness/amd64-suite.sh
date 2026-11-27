#!/usr/bin/env bash
# The product's backup/restore suite on linux/amd64 images, on an arm64 Mac: EMULATION, not real hardware.
A=$SP/agents/backup
. $A/harness/stack.sh home-erp-testupg 18095
export HOME_ERP_IMAGE=home-erp-local-qaamd DOCKER_DEFAULT_PLATFORM=linux/amd64  # affects only this shell
cd $A/src-amd64
docker compose -p home-erp-testupg -f deploy/compose.prod.yaml down -v >/dev/null 2>&1
rm -rf "$BACKUP_HOST_DIR"; mkdir -p "$BACKUP_HOST_DIR"
docker compose -p home-erp-testupg -f deploy/compose.prod.yaml up -d --wait --wait-timeout 300 2>&1 | tail -4
for s in postgres api backup-agent web; do echo "$s uname=$(docker compose -p home-erp-testupg -f deploy/compose.prod.yaml exec -T $s uname -m) image-arch=$(docker image inspect --format '{{.Architecture}}' $(docker inspect --format '{{.Image}}' home-erp-testupg-$s-1))"; done
node scripts/test-backup-restore.mjs http://127.0.0.1:18095
echo "SUITE-EXIT=$?"
