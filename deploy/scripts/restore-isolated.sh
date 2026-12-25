#!/usr/bin/env bash
# Restauro COMPLETO num ambiente descartável e isolado (PostgreSQL temporário
# sem rede e ficheiros temporários). Nunca toca na stack de produção nem nos
# seus volumes. Prova que o backup é recuperável:
#   - o dump restaura sem erros;
#   - as contagens batem com as registadas no backup;
#   - cada ficheiro restaurado tem o SHA-256 guardado na base (file_objects).
#
#   ./scripts/restore-isolated.sh /caminho/home-erp-<data>
#
# Modo docker: contentor PostgreSQL temporário com `--network none`.
# Modo direct (dentro do backup-agent): servidor PostgreSQL temporário, só em
# socket Unix, numa pasta temporária (sem rede, sem o servidor de produção).
source "$(dirname "$0")/lib.sh"
DIR="$(cd "${1:?Uso: restore-isolated.sh <diretório do backup>}" && pwd)"

# REHEARSED says "this set has passed a restore rehearsal": retention never deletes
# the newest marked set. Only evidence that the set itself is bad removes it
# (bad_set); a full disk, an interruption or a compatibility refusal does not.
"$DEPLOY_DIR/scripts/verify-backup.sh" "$DIR"
damaged="$(damaged_originals "$DIR")"
[[ -z "$damaged" ]] || bad_set "$DIR" "o conjunto está INCOMPLETO ($damaged ficheiro(s) original(is) em falta ou alterado(s) quando foi feito) e não pode ser restaurado."

WORK="$(mktemp -d)"
COUNTS="$WORK/counts.txt"; LIST="$WORK/files.list"

if [[ "$MODE" == direct ]]; then
  PGBIN="$(dirname "$(command -v initdb)")"
  SOCK="$WORK/sock"; mkdir "$SOCK"
  cleanup() { "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf -- "$WORK"; }
  trap cleanup EXIT
  echo "[restore] PostgreSQL temporário (socket local, sem rede)"
  "$PGBIN/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
  "$PGBIN/pg_ctl" -D "$WORK/data" -w -l "$WORK/pg.log" \
    -o "-c listen_addresses= -c unix_socket_directories=$SOCK -c port=5499 -c fsync=off -c shared_buffers=64MB" start >/dev/null
  iso() { env -u PGPASSWORD -u PGHOST -u PGUSER -u PGDATABASE -u PGPORT "$@"; }
  iso_psql() { iso psql -X -q -h "$SOCK" -p 5499 -U postgres -d restore -At -F' ' -v ON_ERROR_STOP=1 "$@"; }
  iso createdb -h "$SOCK" -p 5499 -U postgres restore
  echo "[restore] pg_restore"
  iso pg_restore -h "$SOCK" -p 5499 -U postgres -d restore --no-owner --exit-on-error < "$DIR/db.dump"
else
  # Ownership is proven by a label with a value only this run has: the cleanup
  # removes what carries it, never "whatever has this name". A name built from the
  # process id could already belong to someone else's container.
  TOKEN="$$-$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"
  NAME="home-erp-restore-$TOKEN"
  LABEL="home-erp.rehearsal=$TOKEN"
  # -v: the PostgreSQL image declares a volume for its data, and without it every
  # rehearsal would leave a full copy of the restored database on this disk. It
  # removes only the anonymous volumes of that container, never a named one.
  cleanup() {
    local id
    for id in $(docker ps -aq --filter "label=$LABEL" 2>/dev/null); do docker rm -f -v "$id" >/dev/null 2>&1 || true; done
    rm -rf -- "$WORK"
  }
  trap cleanup EXIT
  echo "[restore] PostgreSQL temporário ($NAME), sem rede"
  docker run -d --name "$NAME" --label "$LABEL" --network none -e POSTGRES_PASSWORD=restore-test-only -e POSTGRES_DB=restore "$TOOLS_IMAGE" >/dev/null
  wait_pg_ready "$NAME" || die "PostgreSQL temporário não aceitou ligações TCP a tempo; restauro cancelado."
  echo "[restore] pg_restore"
  docker exec -i "$NAME" pg_restore -U postgres -d restore --no-owner --exit-on-error < "$DIR/db.dump"
  iso_psql() { docker exec "$NAME" psql -U postgres -d restore -At -F' ' "$@"; }
fi

echo "[restore] contagens"
iso_psql -c "$COUNT_SQL" > "$COUNTS"
diff -u "$DIR/counts.txt" "$COUNTS" || bad_set "$DIR" "contagens diferentes"
echo "[restore] contagens iguais às do backup"
echo "[restore] migrations registadas: $(iso_psql -c 'select count(*) from _prisma_migrations')"

echo "[restore] compatibilidade com o sistema de destino"
if [[ "$MODE" == direct ]]; then
  iso_psql -c "$MIG_SQL" > "$WORK/backup.mig"
  # Contado antes de chamar a verificação (ver restore-live.sh): uma falha não pode virar «0 por concluir».
  unfinished="$(iso_psql -c "$UNFIN_SQL")" || die "não foi possível contar as migrations por concluir do backup"
  run_compat "$DIR" "$WORK/backup.mig" "$unfinished" "$WORK" || die "backup incompatível ou não comprovadamente seguro para este sistema (ver [compat])"
else
  # This rehearsal proves the set, in a temporary database; it replaces nothing. It goes on without
  # the check, and its result says so. The real restore (direct mode only) always checks.
  run_compat || UNCHECKED=" · compatibilidade com o sistema de destino NÃO verificada"
fi

echo "[restore] ficheiros: extrair para pasta temporária e conferir SHA-256"
mkdir "$WORK/files"
tar xzf "$DIR/files.tar.gz" -C "$WORK/files"
iso_psql -c "$FILES_SQL" > "$LIST"
BAD="$(check_files_sha "$WORK/files" "$LIST")"
[[ "$BAD" == "0" ]] || bad_set "$DIR" "$BAD ficheiro(s) com SHA-256 diferente ou em falta"
# Um conjunto cuja compatibilidade não foi verificada não é marcado como ensaiado: a retenção
# protegeria «o que se prova restaurar» sem prova (L10-02). O ensaio em si continua válido.
if [[ -n "${UNCHECKED:-}" ]]; then
  echo "[restore] conjunto NÃO marcado como ensaiado: a compatibilidade com o destino não foi verificada"
elif ! { printf 'rehearsed_utc=%s\n' "$(date -u +%FT%TZ)" > "$DIR/REHEARSED"; } 2>/dev/null; then
  echo "[restore] aviso: não foi possível marcar o conjunto como ensaiado (a retenção não o protege)"
fi
echo "[restore] RESTAURO ISOLADO OK (nada foi alterado em produção)${UNCHECKED:-}"
