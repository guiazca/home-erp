#!/usr/bin/env bash
# Restauro completo e independente, dentro do contentor `backup-agent`: o
# procedimento de recuperação para quando a API (ou o próprio serviço) não
# arranca. Normalmente chamado por recover.sh no anfitrião.
#
#   restore-full.sh <diretório do backup> [--skip-safety-backup]
#
# verificação → restauro isolado → backup de segurança → restauro real
# (com bloqueio de escritas). Para no primeiro erro.
source "$(dirname "$0")/lib.sh"
[[ "$MODE" == direct ]] || die "restore-full.sh só corre dentro do backup-agent."
DIR="$(cd "${1:?Uso: restore-full.sh <diretório do backup> [--skip-safety-backup]}" && pwd)"
S="$DEPLOY_DIR/scripts"

# One lock for the whole recovery: a scheduled backup must not run, and prune,
# while the chosen set is still being rehearsed.
lock_operation
export HOME_ERP_LOCK_HELD=1

# Before anything, whatever the options: a restore left unfinished needs the owner.
# Without this, a missing database stopped at the safety backup with other advice,
# and the block could be removed on the way out.
if ! check_interrupted_state "$PGDATABASE" "$(date -u +%Y%m%dT%H%M%SZ)"; then
  [[ -z "${MAINTENANCE_FILE:-}" || -f "$MAINTENANCE_FILE" ]] \
    || echo "{\"since\":\"$(date -u +%FT%TZ)\",\"phase\":\"Restauro\",\"jobId\":\"cli\"}" > "$MAINTENANCE_FILE"
  exit 3
fi

"$S/verify-backup.sh" "$DIR"
"$S/restore-isolated.sh" "$DIR"

# Writes are blocked BEFORE the safety backup, so nothing can be written between
# the state that is saved and the state that is replaced. A block left by an
# earlier failure is never removed by a run that changed nothing.
MAINT_FILE="${MAINTENANCE_FILE:-}"
HOME_ERP_MAINT_PREEXISTING=0
[[ -n "$MAINT_FILE" && -f "$MAINT_FILE" ]] && HOME_ERP_MAINT_PREEXISTING=1
export HOME_ERP_MAINT_PREEXISTING
if [[ -n "$MAINT_FILE" ]]; then
  echo "{\"since\":\"$(date -u +%FT%TZ)\",\"phase\":\"Restauro\",\"jobId\":\"cli\"}" > "$MAINT_FILE"
  sleep "${MAINTENANCE_SETTLE_S:-3}"
fi
if [[ "${2:-}" == "--skip-safety-backup" ]]; then
  echo "[restore-full] AVISO: sem backup de segurança do estado atual (pedido explicitamente)."
else
  echo "[restore-full] backup de segurança do estado atual"
  OUT="$(mktemp)"
  BACKUP_DIR="$(dirname "$DIR")" "$S/backup.sh" --label prerestore | tee "$OUT" \
    || {
      rm -f -- "$OUT"
      [[ "$HOME_ERP_MAINT_PREEXISTING" == 0 && -n "$MAINT_FILE" ]] && rm -f "$MAINT_FILE"
      die "o backup de segurança falhou; repita com --skip-safety-backup só se o estado atual for irrecuperável."
    }
  SAFETY="$(sed -nE 's/^RESULT name=([^ ]+) .*/\1/p' "$OUT")"
  rm -f -- "$OUT"
  # Sem o nome do backup de segurança não há cópia do estado atual: o restauro não avança (L10-01).
  if [[ -z "$SAFETY" ]]; then
    [[ "$HOME_ERP_MAINT_PREEXISTING" == 0 && -n "$MAINT_FILE" ]] && rm -f "$MAINT_FILE"
    die "o backup de segurança não indicou o seu nome (linha RESULT ausente); nada foi alterado. Repita com --skip-safety-backup só se o estado atual for irrecuperável."
  fi
  damaged="$(damaged_originals "$(dirname "$DIR")/$SAFETY")"
  if [[ -n "$SAFETY" && -n "$damaged" ]]; then
    # restore-live.sh repeats it as its last line. It is handed over, not printed
    # after: `exec` below keeps signals reaching the rollback of the live restore.
    export HOME_ERP_SAFETY_WARNING="[restore-full] AVISO: o backup de segurança $SAFETY está INCOMPLETO ($damaged ficheiro(s) original(is) em falta ou alterado(s)) e NÃO pode ser restaurado."
    echo "$HOME_ERP_SAFETY_WARNING"
  fi
fi
exec "$S/restore-live.sh" "$DIR" --maintenance
