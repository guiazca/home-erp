#!/usr/bin/env bash
# Gera um .env de produção com segredos aleatórios (permissões 0600).
# Recusa-se a sobrescrever um ficheiro existente.
set -euo pipefail

OUT="${1:-$(dirname "$0")/../.env}"
AGENT_OUT="${2:-$(dirname "$OUT")/.env.backup-agent}"
PG_OUT="$(dirname "$OUT")/.env.postgres"
for f in "$OUT" "$AGENT_OUT" "$PG_OUT"; do
  if [[ -e "$f" ]]; then
    echo "Recusado: $f já existe. Apague-o conscientemente ou indique outro caminho." >&2
    exit 1
  fi
done
TOKEN="$(openssl rand -hex 32)"

PG_PASS="$(openssl rand -hex 24)"
umask 077
cat > "$OUT" <<ENV
POSTGRES_USER=homeerp
POSTGRES_DB=homeerp
POSTGRES_PASSWORD=${PG_PASS}
DATABASE_URL=postgresql://homeerp:${PG_PASS}@postgres:5432/homeerp?schema=public
SESSION_SECRET=$(openssl rand -hex 32)
API_LOG_LEVEL=info
BACKUP_AGENT_TOKEN=${TOKEN}
SYSTEM_INFO_TOKEN=$(openssl rand -hex 32)
MAIL_TOKEN_KEY=$(openssl rand -base64 32)
COOKIE_SECURE=false
CORS_ORIGINS=http://localhost:8080
ENV
chmod 600 "$OUT"

# Segredos do serviço de backup: só o necessário (nunca SESSION_SECRET nem DATABASE_URL).
cat > "$AGENT_OUT" <<ENV
POSTGRES_USER=homeerp
POSTGRES_DB=homeerp
POSTGRES_PASSWORD=${PG_PASS}
BACKUP_AGENT_TOKEN=${TOKEN}
ENV
chmod 600 "$AGENT_OUT"
# Segredos do contentor postgres: só as variáveis que a imagem lê (L09-01).
cat > "$PG_OUT" <<ENV
POSTGRES_USER=homeerp
POSTGRES_DB=homeerp
POSTGRES_PASSWORD=${PG_PASS}
ENV
chmod 600 "$PG_OUT"
echo "Criado $PG_OUT (0600), só com as variáveis do PostgreSQL."
echo "Criado $AGENT_OUT (0600), só com os segredos do serviço de backup."
echo "Criado $OUT (0600). Guarde uma cópia dos segredos num sítio seguro (ex.: Vaultwarden/Infisical)."
