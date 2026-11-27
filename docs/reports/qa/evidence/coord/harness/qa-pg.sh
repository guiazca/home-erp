#!/usr/bin/env bash
# Throwaway PostgreSQL for QA-001. Synthetic data only; loopback only.
# usage: qa-pg.sh up <area> <port> | down <area> | url <area> <port> <db>
set -euo pipefail
cmd="$1"; area="$2"
[[ "$area" =~ ^[a-z0-9]+$ ]] || { echo "invalid area" >&2; exit 2; }
name="home-erp-qa-$area-pg"
case "$cmd" in
  up)
    port="$3"
    docker run -d --name "$name" --label home-erp-qa=1 -p "127.0.0.1:$port:5432" \
      -e POSTGRES_USER=qa -e POSTGRES_DB=qa -e POSTGRES_HOST_AUTH_METHOD=trust \
      -e TZ=UTC -e PGTZ=UTC postgres:17-alpine >/dev/null
    for _ in $(seq 1 60); do
      docker exec "$name" pg_isready -h 127.0.0.1 -U qa -d qa -q && { echo "$name ready on 127.0.0.1:$port"; exit 0; }
      sleep 1
    done
    echo "not ready" >&2; exit 1 ;;
  down) docker rm -f -v "$name" >/dev/null && echo "$name removed" ;;
  url) echo "postgresql://qa@127.0.0.1:$3/$4?schema=public&connection_limit=10" ;;
  *) exit 2 ;;
esac
