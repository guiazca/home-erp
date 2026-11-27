#!/usr/bin/env bash
# usage: fresh.sh <n> <ver>  -> tears nothing down; rotates old backups aside and brings up a stack with new volumes
set -euo pipefail
X="$(cd "$(dirname "$0")/.." && pwd)"; P="home-erp-testqaxb$1"
[[ -z "$(docker ps -aq --filter "label=com.docker.compose.project=$P")" ]] || { echo "$P still up" >&2; exit 1; }
up=$(docker ps --format '{{.Label "com.docker.compose.project"}}' | { grep '^home-erp-testqaxb' || true; } | sort -u | wc -l | tr -d ' ')
[[ "$up" -lt 2 ]] || { echo "refusing: already $up own stacks up" >&2; exit 1; }
if [[ -d "$X/stacks/$P/backups" && -n "$(ls -A "$X/stacks/$P/backups")" ]]; then mv "$X/stacks/$P/backups" "$X/stacks/$P/backups.$(date +%H%M%S)"; mkdir "$X/stacks/$P/backups"; fi
"$X/harness/stack.sh" "$1" "$2" up >/dev/null 2>&1 && echo "$P ($2) up on 127.0.0.1:$((18400+$1))"
