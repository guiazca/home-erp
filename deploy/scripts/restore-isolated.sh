#!/usr/bin/env bash
# Restauro COMPLETO num ambiente descartável e isolado (PostgreSQL temporário
# sem rede e volume temporário). Nunca toca na stack de produção nem nos seus
# volumes. Prova que o backup é recuperável:
#   - o dump restaura sem erros;
#   - as contagens batem com as registadas no backup;
#   - cada ficheiro restaurado tem o SHA-256 guardado na base (file_objects).
#
#   ./scripts/restore-isolated.sh /caminho/home-erp-<data>
source "$(dirname "$0")/lib.sh"
DIR="$(cd "${1:?Uso: restore-isolated.sh <diretório do backup>}" && pwd)"

"$DEPLOY_DIR/scripts/verify-backup.sh" "$DIR"

NAME="home-erp-restore-$$"
VOL="home-erp-restore-files-$$"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; docker volume rm "$VOL" >/dev/null 2>&1 || true; }
trap cleanup EXIT

echo "[restore] PostgreSQL temporário ($NAME), sem rede"
docker run -d --name "$NAME" --network none -e POSTGRES_PASSWORD=restore-test-only -e POSTGRES_DB=restore "$TOOLS_IMAGE" >/dev/null
for _ in $(seq 1 30); do docker exec "$NAME" pg_isready -U postgres -d restore >/dev/null 2>&1 && break; sleep 2; done

echo "[restore] pg_restore"
docker exec -i "$NAME" pg_restore -U postgres -d restore --no-owner --exit-on-error < "$DIR/db.dump"

echo "[restore] contagens"
docker exec "$NAME" psql -U postgres -d restore -At -F' ' -c "$COUNT_SQL" > "$DIR/../.restore-counts.$$"
if diff -u "$DIR/counts.txt" "$DIR/../.restore-counts.$$"; then echo "[restore] contagens iguais às do backup"
else rm -f "$DIR/../.restore-counts.$$"; echo "FALHA: contagens diferentes" >&2; exit 1; fi
rm -f "$DIR/../.restore-counts.$$"

echo "[restore] migrations registadas: $(docker exec "$NAME" psql -U postgres -d restore -At -c 'select count(*) from _prisma_migrations')"

echo "[restore] ficheiros: extrair para volume temporário e conferir SHA-256"
docker volume create "$VOL" >/dev/null
docker run --rm -v "$VOL:/data" -v "$DIR:/in:ro" "$TOOLS_IMAGE" tar xzf /in/files.tar.gz -C /data
LIST="$(docker exec "$NAME" psql -U postgres -d restore -At -F' ' -c 'select "householdId" || chr(47) || "storageKey", sha256 from file_objects')"
BAD=$(docker run --rm -v "$VOL:/data:ro" -e LIST="$LIST" "$TOOLS_IMAGE" bash -c '
  bad=0; n=0
  while read -r path sum; do
    [ -z "$path" ] && continue
    n=$((n+1))
    got=$(sha256sum "/data/$path" 2>/dev/null | cut -d" " -f1)
    [ "$got" = "$sum" ] || { echo "MISMATCH $path" >&2; bad=$((bad+1)); }
  done <<< "$LIST"
  echo "$n ficheiros conferidos" >&2; echo $bad')
[[ "$BAD" == "0" ]] || { echo "FALHA: $BAD ficheiro(s) com SHA-256 diferente ou em falta" >&2; exit 1; }
echo "[restore] RESTAURO ISOLADO OK (nada foi alterado em produção)"
