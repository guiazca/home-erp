#!/usr/bin/env bash
# Prova o manifesto de um conjunto de backup (RV-04): num conjunto com meta=2 o
# SHA256SUMS tem de cobrir também o INFO.txt, porque traz originals_damaged, que decide
# se o conjunto é restaurável. Usa um pg_dump real de uma base temporária e o
# verify-backup.sh real (modo Docker, com a imagem de PostgreSQL). Só mexe em contentores
# e diretórios próprios, removidos no fim.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PG_IMAGE="${PG_IMAGE:-postgres:17-bookworm}"
PG="home-erp-manifest-test-pg-$$"
WORK="$(mktemp -d)"
fail=0

cleanup() {
  docker rm -f "$PG" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

check() { # <nome> <comando…>
  local label="$1"; shift
  if "$@"; then echo "ok   $label"; else echo "FAIL $label"; fail=1; fi
}

sha() { # soma SHA-256 de um ficheiro, em macOS ou Linux
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

# Um pg_dump real (formato custom) de uma base temporária, sem dados pessoais.
docker run -d --name "$PG" -e POSTGRES_PASSWORD=sintetica "$PG_IMAGE" >/dev/null
for _ in $(seq 1 60); do docker exec "$PG" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 && break; sleep 1; done
docker exec "$PG" psql -h 127.0.0.1 -U postgres -qc 'create table sintetica (id int);' >/dev/null
docker exec "$PG" pg_dump -h 127.0.0.1 -U postgres -Fc postgres > "$WORK/dump.bin"
mkdir -p "$WORK/files"; printf 'x' > "$WORK/files/a.txt"

# make_set <dir>: um conjunto meta=2 como o backup.sh o escreve depois da correção.
make_set() {
  local dir="$1"
  mkdir -p "$dir"
  cp "$WORK/dump.bin" "$dir/db.dump"
  tar -czf "$dir/files.tar.gz" -C "$WORK/files" .
  printf 'users 1\n' > "$dir/counts.txt"
  printf '0001_init\n' > "$dir/migrations.txt"
  printf 'created_utc=20261220T000000Z app_version=0.4.0-alpha.0 kind=regular meta=2 schema_count=1 schema_latest=0001_init\n' > "$dir/INFO.txt"
  (cd "$dir" && for f in db.dump files.tar.gz counts.txt migrations.txt INFO.txt; do echo "$(sha "$f")  $f"; done > SHA256SUMS)
}

verify_ok() { HOME_ERP_MODE=docker bash "$ROOT/deploy/scripts/verify-backup.sh" "$1" >/dev/null 2>&1; }
# Recusa com o motivo do próprio script (FALHA: …). Um erro de ambiente (Docker, caminho,
# sintaxe) tem código 1 também, por isso o código sozinho não prova nada (L13-19).
verify_refused() {
  local out
  out="$(HOME_ERP_MODE=docker bash "$ROOT/deploy/scripts/verify-backup.sh" "$1" 2>&1)" && return 1
  [[ "$out" == *"FALHA: $2"* ]]
}

# 1. Conjunto íntegro, com INFO.txt no manifesto: passa.
make_set "$WORK/integro"
check "conjunto íntegro (INFO.txt no manifesto) passa" verify_ok "$WORK/integro"

# 2. INFO.txt adulterado depois de o manifesto ser escrito: recusado pela soma.
make_set "$WORK/adulterado"
sed -i.bak 's/schema_count=1/schema_count=1 originals_damaged=2/' "$WORK/adulterado/INFO.txt"
check "INFO.txt alterado depois do manifesto (originals_damaged) é recusado" verify_refused "$WORK/adulterado" "INFO.txt não confere com SHA256SUMS"

# 3. O atacante reduz o manifesto para os quatro ficheiros antigos e adultera o INFO.txt:
#    antes da correção passava; agora tem de ser recusado porque meta=2 exige o INFO.txt.
make_set "$WORK/rebaixado"
(cd "$WORK/rebaixado" && for f in db.dump files.tar.gz counts.txt migrations.txt; do echo "$(sha "$f")  $f"; done > SHA256SUMS)
sed -i.bak 's/schema_count=1/schema_count=1 originals_damaged=2/' "$WORK/rebaixado/INFO.txt"
check "manifesto de 4 ficheiros com meta=2 e INFO.txt alterado é recusado" verify_refused "$WORK/rebaixado" "SHA256SUMS não cobre INFO.txt"

# 4. Um conjunto meta=2 cujo manifesto não cobre o INFO.txt é recusado mesmo sem adulteração.
make_set "$WORK/sem-info"
(cd "$WORK/sem-info" && for f in db.dump files.tar.gz counts.txt migrations.txt; do echo "$(sha "$f")  $f"; done > SHA256SUMS)
check "meta=2 sem INFO.txt no manifesto é recusado" verify_refused "$WORK/sem-info" "SHA256SUMS não cobre INFO.txt"

# 5. No modo docker a compatibilidade não é verificável: recusa (código 4), nunca «compatível» (L09-03).
compat_code() { (set +e; HOME_ERP_MODE=docker; source "$ROOT/deploy/scripts/lib.sh"; set +e; run_compat a b 0 c >/dev/null 2>&1; echo $?); }
check "run_compat no modo docker recusa com o código 4" test "$(compat_code)" = 4

if [[ "$fail" == 0 ]]; then echo "RESULTADO: todas as verificações passaram"; else echo "RESULTADO: falhou"; fi
exit "$fail"
