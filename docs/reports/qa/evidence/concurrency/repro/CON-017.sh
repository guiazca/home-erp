#!/usr/bin/env bash
# CON-017: the PostgreSQL healthcheck of compose.yaml and deploy/compose.prod.yaml (pg_isready over the Unix socket)
# reports "ready" during the first initialisation, while TCP - what Prisma and the API use - still refuses.
# No API needed (an API base URL given as first argument is ignored). Own throwaway containers, no published port.
# exit 1 = window observed, 0 = never observed in 3 first boots.
set -euo pipefail
out="$(bash "$(dirname "$0")/../harness/boot-window.sh" 3)"
echo "$out"
echo "$out" | grep -Eq 'samples_socket_ok_but_tcp_refused=[1-9]' && { echo "DEFECT PRESENT"; exit 1; }
echo "defect absent"
