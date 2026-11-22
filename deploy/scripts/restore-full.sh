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

"$S/verify-backup.sh" "$DIR"
"$S/restore-isolated.sh" "$DIR"
if [[ "${2:-}" == "--skip-safety-backup" ]]; then
  echo "[restore-full] AVISO: sem backup de segurança do estado atual (pedido explicitamente)."
else
  echo "[restore-full] backup de segurança do estado atual"
  BACKUP_DIR="$(dirname "$DIR")" "$S/backup.sh" --label prerestore \
    || die "o backup de segurança falhou; repita com --skip-safety-backup só se o estado atual for irrecuperável."
fi
exec "$S/restore-live.sh" "$DIR" --maintenance
