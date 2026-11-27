#!/usr/bin/env bash
# First start of a fresh PostgreSQL: when does the compose healthcheck command (Unix socket) say "ready",
# and when does TCP (what the API and Prisma use) answer? Samples inside the container. No published port.
set -euo pipefail
name=home-erp-qa-concurrency-boot
for round in $(seq 1 "${1:-6}"); do
  docker run -d --name "$name" -e POSTGRES_USER=qa -e POSTGRES_PASSWORD=synthetic-only -e POSTGRES_DB=qa postgres:17-alpine >/dev/null
  docker exec "$name" sh -c '
    first_sock=""; first_tcp=""; gap=0; both=0; i=0
    while [ $i -lt 1500 ]; do
      i=$((i+1))
      s=0; t=0
      pg_isready -q -U qa -d qa && s=1
      pg_isready -q -h 127.0.0.1 -U qa -d qa && t=1
      now=$(cut -d" " -f1 /proc/uptime)
      [ $s = 1 ] && [ -z "$first_sock" ] && first_sock=$now
      [ $t = 1 ] && [ -z "$first_tcp" ] && first_tcp=$now
      [ $s = 1 ] && [ $t = 0 ] && gap=$((gap+1))
      if [ $t = 1 ]; then break; fi
    done
    echo "socket-ready=$first_sock tcp-ready=$first_tcp samples_socket_ok_but_tcp_refused=$gap"
  ' | sed "s/^/round $round: /"
  docker rm -f -v "$name" >/dev/null
done
