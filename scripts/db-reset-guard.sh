#!/usr/bin/env bash
# Guarda do db:reset (L01-08): o reset apaga e recria a base de DATABASE_URL, sem
# confirmação. Só deixa passar uma base local cujo nome seja de teste (contém «test»
# ou «_dev»). Corre em apps/api, onde o Prisma lê o .env. Recusa antes de qualquer
# alteração e diz sempre o alvo.
set -euo pipefail

URL="${DATABASE_URL:-}"
if [[ -z "$URL" && -f .env ]]; then
  URL="$(grep -E '^DATABASE_URL=' .env | head -1 | cut -d= -f2- | tr -d "\"'" || true)"
fi
[[ -n "$URL" ]] || { echo "db:reset recusado: DATABASE_URL não definida." >&2; exit 1; }

rest="${URL#*://}"
hostpart="${rest#*@}"
host="${hostpart%%[:/]*}"
db="${hostpart#*/}"
db="${db%%\?*}"

case "$host" in
  localhost|127.0.0.1|'[::1]'|::1) ;;
  *) echo "db:reset recusado: o host «$host» não é local." >&2; exit 1 ;;
esac
case "$db" in
  *test*|*_dev*) ;;
  *) echo "db:reset recusado: a base «$db» não tem nome de teste ou de desenvolvimento (esperado: contém «test» ou «_dev»)." >&2; exit 1 ;;
esac
echo "db:reset: vai apagar e recriar a base «$db» em $host."
