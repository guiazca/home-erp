#!/usr/bin/env bash
# Verifica a integridade de um conjunto de backup (sem tocar em nenhuma base).
#   ./scripts/verify-backup.sh /caminho/home-erp-<data>
source "$(dirname "$0")/lib.sh"
DIR="${1:?Uso: verify-backup.sh <diretório do backup>}"
cd "$DIR"

echo "[verify] SHA-256"
while read -r sum file; do
  [[ "$(sha256_of "$file")" == "$sum" ]] || { echo "FALHA: $file não confere com SHA256SUMS" >&2; exit 1; }
done < SHA256SUMS

echo "[verify] dump legível (pg_restore --list)"
n=$(docker run --rm -i "$TOOLS_IMAGE" pg_restore --list < db.dump | grep -c ' TABLE ')
[[ "$n" -gt 0 ]] || { echo "FALHA: dump sem tabelas" >&2; exit 1; }
echo "[verify] $n tabelas no dump"

echo "[verify] arquivo de ficheiros legível"
tar tzf files.tar.gz >/dev/null || { echo "FALHA: files.tar.gz corrompido" >&2; exit 1; }
echo "[verify] OK"
