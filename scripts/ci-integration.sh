#!/usr/bin/env bash
# PostgreSQL gate shared by ci.yml and release.yml: apply every migration to an
# empty database, check that they produce exactly the schema, and run the
# integration tests. Needs the dependencies and the Prisma client in place.
set -euo pipefail

# Trust authentication on 127.0.0.1:5432: a throwaway server with no data, on a
# runner that is thrown away. Not something to start on anyone's machine.
[[ "${GITHUB_ACTIONS:-}" == true && "${CI:-}" == true ]] || { echo "ci-integration: só corre no GitHub Actions (localmente: pnpm test:integration com uma base descartável sua)." >&2; exit 1; }

URL=postgresql://postgres@127.0.0.1:5432/homeerp_ci_it?schema=public
# The trust-auth container never outlives this script, even when a step fails (senior review L10-16).
trap 'docker rm -f ci-postgres >/dev/null 2>&1' EXIT
if docker inspect ci-postgres >/dev/null 2>&1; then docker rm -f ci-postgres >/dev/null; fi
docker run -d --name ci-postgres -p 127.0.0.1:5432:5432 \
  -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=homeerp_ci_it -e TZ=UTC -e PGTZ=UTC \
  postgres:17-alpine >/dev/null
# Over TCP: during initialisation the server answers only on its socket.
for _ in $(seq 1 60); do
  docker exec ci-postgres pg_isready -h 127.0.0.1 -U postgres -d homeerp_ci_it -q && break
  sleep 1
done
docker exec ci-postgres pg_isready -h 127.0.0.1 -U postgres -d homeerp_ci_it -q || { echo "PostgreSQL não ficou pronto." >&2; exit 1; }
cd "$(dirname "$0")/../apps/api"
DATABASE_URL="$URL" pnpm exec prisma migrate deploy
# The migrations must produce exactly the schema.
DATABASE_URL="$URL" pnpm exec prisma migrate diff --from-url "$URL" \
  --to-schema-datamodel prisma --exit-code
# Optional shard, e.g. 2/4: each shard runs its own files on its own database (see ci.yml).
shard="${1:-}"
if [[ -n "$shard" && ! "$shard" =~ ^[0-9]+/[0-9]+$ ]]; then echo "ci-integration: shard inválido: $shard" >&2; exit 2; fi
DATABASE_URL="$URL" TEST_DATABASE_URL="$URL" pnpm test:integration ${shard:+-- --shard="$shard"}
