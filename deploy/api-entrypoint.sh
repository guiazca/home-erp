#!/bin/sh
# Aplica as migrations pendentes e arranca a API.
# `migrate deploy` só aplica migrations já escritas; nunca faz reset, nunca
# gera migrations e nunca apaga dados. Se falhar, o contentor não arranca.
set -eu

if [ "${SKIP_MIGRATIONS:-false}" != "true" ]; then
  echo "[entrypoint] prisma migrate deploy"
  node_modules/.bin/prisma migrate deploy --schema prisma/schema.prisma
fi

exec "$@"
