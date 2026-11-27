#!/usr/bin/env bash
# XCR-001: the update steps of docs/operations/24-contencao-sec-001.md leave the previous
# nginx.conf loaded. Needs no API base URL (deployment procedure defect).
#   XCR-001.sh <tree with the new deploy/ and docs/> <tree with the previous deploy/>
# Trees come from `git archive <ref> deploy docs`. Own compose project home-erp-qa-xcr on
# 127.0.0.1:3378, local image nginx:1.28-alpine, removed on exit.
# Uses `--force-recreate` only if the update note of the document names it.
# Exit: 1 defect present, 0 absent, 2 setup failed.
set -uo pipefail
NEWT="$(cd "$1" && pwd)"; OLDT="$(cd "$2" && pwd)"; M=mitigations/sec-001-0.3.0
T="$(mktemp -d "$(cd "$(dirname "$0")/.." && pwd)/repro-work.XXXXXX")"; W="$T/deploy"; mkdir -p "$W/$M"
cp "$NEWT/deploy/security-headers.conf" "$W/"; cp "$NEWT/deploy/$M/compose.yaml" "$W/$M/"
cat > "$W/base.yaml" <<'YAML'
services:
  web:
    image: nginx:1.28-alpine
    pull_policy: never
    command: ["timeout", "90", "nginx", "-g", "daemon off;"]
    extra_hosts: ["api:127.0.0.1"]
    ports: ["127.0.0.1:3378:8080"]
    volumes: ["./security-headers.conf:/etc/nginx/security-headers.conf:ro"]
    mem_limit: 64m
    healthcheck: { test: ["CMD", "curl", "-fsS", "http://127.0.0.1:8080/healthz"], interval: 1s, retries: 20 }
YAML
dc() { (cd "$W" && timeout 60 docker compose -p home-erp-qa-xcr -f base.yaml -f "$M/compose.yaml" "$@"); }
trap 'dc down -v --timeout 2 >/dev/null 2>&1; rm -rf -- "$T"' EXIT
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 -H 'Content-Encoding: 0' http://127.0.0.1:3378/healthz || true; }
cp "$OLDT/deploy/$M/nginx.conf" "$W/$M/nginx.conf"; chmod 644 "$W/$M/nginx.conf"
dc up -d --no-deps --wait web >/dev/null 2>&1 || exit 2
before="$(code)"
cp "$NEWT/deploy/$M/nginx.conf" "$W/$M/nginx.conf"
note="$(sed -n '/^> \*\*Se já copiaste/,/^[^>]/p' "$NEWT/docs/operations/24-contencao-sec-001.md")"
extra=(); [[ "$note" == *--force-recreate* ]] && extra=(--force-recreate)
dc up -d ${extra[@]+"${extra[@]}"} --no-deps --wait web 2>&1 | sed 's/^/compose: /'
after="$(code)"
echo "GET /healthz with 'Content-Encoding: 0': before update=$before after documented update=$after (415 = new rule loaded)"
[[ "$before" == 200 ]] || { echo "setup: the previous config should answer 200"; exit 2; }
[[ "$after" == 415 ]] && { echo "ABSENT"; exit 0; }
echo "PRESENT: file on disk has: $(grep 'if ($http_content_encoding' "$W/$M/nginx.conf" | sed 's/^ *//'); nginx still runs the previous rule"
exit 1
