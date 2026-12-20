#!/usr/bin/env bash
# Prova check_archive_members (lib.sh), usado antes de extrair files.tar.gz (RV-05):
# um arquivo com links, caminhos absolutos ou «..» escreve fora da pasta de destino.
# Só cria ficheiros num diretório temporário próprio, removido no fim.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "$ROOT/deploy/scripts/lib.sh"
# Without the function every refusal below would pass by accident (command not found).
declare -F check_archive_members >/dev/null || { echo "FAIL check_archive_members() não está definida em lib.sh"; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
fail=0

expect_ok() { # <nome> <arquivo>
  if check_archive_members "$2" 2>/dev/null; then echo "ok   $1"; else echo "FAIL $1 (recusado)"; fail=1; fi
}
expect_refused() { # <nome> <arquivo>
  if check_archive_members "$2" 2>/dev/null; then echo "FAIL $1 (aceite)"; fail=1; else echo "ok   $1"; fi
}

# 1. Um arquivo normal (ficheiros e pastas) passa.
mkdir -p "$WORK/normal/sub"
printf 'x' > "$WORK/normal/sub/a.txt"
tar -czf "$WORK/ok.tar.gz" -C "$WORK/normal" .
expect_ok "arquivo normal passa" "$WORK/ok.tar.gz"

# 2. Link simbólico para fora da pasta.
mkdir -p "$WORK/symlink"
ln -s /etc/passwd "$WORK/symlink/porta"
tar -czf "$WORK/symlink.tar.gz" -C "$WORK/symlink" .
expect_refused "link simbólico é recusado" "$WORK/symlink.tar.gz"

# 3. Link rígido (um membro é uma ligação a outro).
mkdir -p "$WORK/hard"
printf 'y' > "$WORK/hard/a"
ln "$WORK/hard/a" "$WORK/hard/b"
tar -czf "$WORK/hard.tar.gz" -C "$WORK/hard" .
expect_refused "link rígido é recusado" "$WORK/hard.tar.gz"

# 4. Caminho absoluto.
mkdir -p "$WORK/abs"
printf 'z' > "$WORK/abs/f"
tar -czPf "$WORK/abs.tar.gz" "$WORK/abs/f"
expect_refused "caminho absoluto é recusado" "$WORK/abs.tar.gz"

# 5. Caminho com «..» a sair da pasta de destino.
mkdir -p "$WORK/dotdot/inner"
printf 'w' > "$WORK/dotdot/escape"
tar -czf "$WORK/dotdot.tar.gz" -C "$WORK/dotdot/inner" ../escape
expect_refused "«..» no caminho é recusado" "$WORK/dotdot.tar.gz"

# 6. Arquivo corrompido: tem de falhar, não parecer vazio.
printf "isto nao e um tar.gz" > "$WORK/corrupt.tar.gz"
expect_refused "arquivo corrompido é recusado" "$WORK/corrupt.tar.gz"

if [[ "$fail" == 0 ]]; then echo "RESULTADO: todas as verificações passaram"; else echo "RESULTADO: falhou"; fi
exit "$fail"
