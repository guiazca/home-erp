#!/bin/sh
# Aplica as migrations pendentes e arranca a API.
# `migrate deploy` só aplica migrations já escritas; nunca faz reset, nunca
# gera migrations e nunca apaga dados. Se falhar, o contentor não arranca.
set -eu

# Antes de qualquer migration: `migrate deploy` cria uma base em falta e preenche
# uma vazia. Numa instalação que já tinha dados, o arranque para aqui (D6).
node dist/platform/cli/preflight.js

if [ "${SKIP_MIGRATIONS:-false}" != "true" ]; then
  echo "[entrypoint] prisma migrate deploy"
  node_modules/.bin/prisma migrate deploy --schema prisma/schema.prisma
fi

exec "$@"
