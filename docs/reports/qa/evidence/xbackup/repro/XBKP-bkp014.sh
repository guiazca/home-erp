#!/usr/bin/env bash
# BKP-014 cross-check: image resolution without HOME_ERP_VERSION. Read-only (docker compose config). exit 1 = present.
# usage: XBKP-bkp014.sh <dir containing deploy/ of the release under test>
set -euo pipefail
SRC="$1"; T="$(mktemp -d "${TMPDIR:-/tmp}/xb14.XXXXXX")"; trap 'rm -rf "$T"' EXIT
cp -R "$SRC/deploy" "$T/deploy"; bash "$T/deploy/scripts/gen-secrets.sh" "$T/deploy/.env" "$T/deploy/.env.backup-agent" >/dev/null
run() { env -i PATH="$PATH" HOME="$HOME" BACKUP_HOST_DIR="$T" "$@" docker compose -p home-erp-testqaxbcfg -f "$T/deploy/compose.prod.yaml" config --images | sort | tr '\n' ' '; echo; }
echo "no HOME_ERP_VERSION:                       $(run)"
echo "version only in a custom ENV_FILE:         $(cp "$T/deploy/.env" "$T/other.env"; echo HOME_ERP_VERSION=0.3.0 >> "$T/other.env"; mv "$T/deploy/.env" "$T/deploy/.env.keep"; run ENV_FILE="$T/other.env" BACKUP_AGENT_ENV_FILE="$T/deploy/.env.backup-agent"; mv "$T/deploy/.env.keep" "$T/deploy/.env")"
echo "version in deploy/.env (interpolation file): $(echo HOME_ERP_VERSION=0.3.0 >> "$T/deploy/.env"; run)"
sed -i.bak '/^HOME_ERP_VERSION=/d' "$T/deploy/.env"
run | grep -q ':api-0.2.0' && exit 1 || exit 0
