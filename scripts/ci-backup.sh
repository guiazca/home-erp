#!/usr/bin/env bash
# Integration suite of the backup agent (issue #208), shared by ci.yml and release.yml.
# It runs the real backup, restore and rollback mechanisms against Docker and a
# disposable PostgreSQL, with synthetic data. Each suite cleans up what it creates.
#
# Needs Docker and the backup-agent image under test, built from this commit:
#   docker build -f deploy/Dockerfile.backup-agent -t home-erp-backup-agent:ci .
#   AGENT_IMAGE=home-erp-backup-agent:ci bash scripts/ci-backup.sh
#
# Chosen for the critical criteria of #208, without repeating the whole suite:
#   consistency   a backup reported as successful is restorable (BKP-001, BKP-002)
#   restore       a live restore that fails or is cut never claims more than it knows (BKP-007, BKP-010)
#   cleanup       the restore rehearsal leaves nothing behind and removes nothing it does not own
#   manifest      the manifest of a backup set covers what decides whether it is restorable (RV-04)
#   exclusion     two operations on the same installation never run at once (BKP-015, lock)
#
# The first failing suite stops the run: nothing after it is reported as passed.
set -euo pipefail

: "${AGENT_IMAGE:?AGENT_IMAGE must name the backup-agent image under test}"
# The lock suite needs flock. Without it the suite would print a skip and pass, so a
# missing flock stops this run instead of letting the locking criterion go untested.
command -v flock >/dev/null || { echo "ci-backup: flock em falta: o ensaio de bloqueio não pode ser omitido." >&2; exit 1; }

cd "$(dirname "$0")/.."

run() {
  echo "::group::$*"
  "$@"
  echo "::endgroup::"
}

run node scripts/test-backup-consistency.mjs
run node scripts/test-restore-recovery.mjs
run node scripts/test-restore-cleanup.mjs
run bash scripts/test-backup-manifest.sh
run bash scripts/test-bkp015-locking.sh

echo "backup-agent integration suites: all passed"
