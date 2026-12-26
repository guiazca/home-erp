#!/usr/bin/env bash
# Verifica a integridade de um conjunto de backup (sem tocar em nenhuma base).
#   ./scripts/verify-backup.sh /caminho/home-erp-<data>
source "$(dirname "$0")/lib.sh"
DIR="${1:?Uso: verify-backup.sh <diretório do backup>}"
[[ -d "$DIR" ]] || die "diretório inexistente"
cd "$DIR"

for f in db.dump files.tar.gz counts.txt SHA256SUMS INFO.txt; do
  [[ -f "$f" ]] || bad_set . "$f em falta no conjunto"
done

echo "[verify] SHA-256"
# O manifesto tem de cobrir exatamente os três ficheiros (um manifesto truncado não prova nada).
# Backups antigos: 3 ficheiros. Backups 0.2.0+ (meta=2): 4, incluindo migrations.txt.
LISTED="$(cut -c67- SHA256SUMS | LC_ALL=C sort | tr '\n' ' ')"
if grep -qw 'meta=2' INFO.txt; then
  # INFO.txt is covered too: it says whether the set is restorable (originals_damaged).
  [[ "$LISTED" == "INFO.txt counts.txt db.dump files.tar.gz migrations.txt " ]] || bad_set . "SHA256SUMS não cobre INFO.txt, db.dump, files.tar.gz, counts.txt e migrations.txt"
else
  [[ "$LISTED" == "counts.txt db.dump files.tar.gz " ]] || bad_set . "SHA256SUMS não cobre db.dump, files.tar.gz e counts.txt"
fi
while read -r sum file; do
  # A file that cannot be read proves nothing about the set: the mark stays.
  got="$(sha256_of "$file")" || die "não foi possível ler $file"
  [[ "$got" == "$sum" ]] || bad_set . "$file não confere com SHA256SUMS"
done < SHA256SUMS

echo "[verify] dump legível (pg_restore --list)"
n="$(dump_tables db.dump)"
[[ "$n" -gt 0 ]] || die "dump sem tabelas"
echo "[verify] $n tabelas no dump"

echo "[verify] arquivo de ficheiros legível"
check_archive_members files.tar.gz || die "files.tar.gz corrompido ou com membros não aceites"
# A damaged set is intact as stored, which must not read as «this restores».
damaged="$(damaged_originals .)"
if [[ -n "$damaged" ]]; then
  echo "[verify] AVISO: conjunto INCOMPLETO ($damaged ficheiro(s) original(is) em falta ou alterado(s)): o que guardou está íntegro, mas NÃO é restaurável."
else
  echo "[verify] OK"
fi
