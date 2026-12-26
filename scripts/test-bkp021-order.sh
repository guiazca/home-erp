#!/usr/bin/env bash
# BKP-021 (ordering): the newest copy is the latest timestamp, then the highest
# numeric collision suffix (-100 after -10 after -9). Runs the SQL of lib.sh against
# a disposable PostgreSQL 16 container. Needs Docker. Removes what it creates.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LIB="$ROOT/deploy/scripts/lib.sh"
C="home-erp-test-bkp021-order-$$"
DB="homeerp"
cleanup() { docker rm -f "$C" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker run -d --name "$C" -e POSTGRES_PASSWORD=dummy-bkp021-order-only postgres:16 >/dev/null
for _ in $(seq 1 60); do docker exec "$C" pg_isready -U postgres -q 2>/dev/null && break; sleep 1; done
docker exec "$C" pg_isready -U postgres -q || { echo "✗ PostgreSQL did not start" >&2; exit 1; }

adm() { docker exec "$C" psql -U postgres -tAX "$@"; }
# The production functions, not copies of them.
defs="$(sed -n '/^pre_restore_where()/p;/^copy_order()/p;/^newest_copy()/p' "$LIB")"
for fn in pre_restore_where copy_order newest_copy; do
  grep -q "^$fn()" <<<"$defs" || { echo "✗ FAILED: $fn() not found in lib.sh (sed extraction is empty)"; exit 1; }
done
eval "$defs"
declare -F copy_order >/dev/null || { echo "✗ FAILED: copy_order() is not defined in lib.sh"; exit 1; }

mk() { adm -c "create database \"homeerp_pre_restore_$1\"" >/dev/null; }
for stamp in 20261213T110720Z-30 20261213T110721Z 20261213T110721Z-9 20261213T110721Z-10 20261213T110721Z-100; do mk "$stamp"; done

echo "✅ TEST 1: suffixes compare as numbers (-100 is newer than -10 and -9)"
got="$(newest_copy "$DB")"
want="homeerp_pre_restore_20261213T110721Z-100"
[[ "$got" == "$want" ]] || { echo "   ✗ FAILED: newest is '$got', expected '$want'"; exit 1; }
echo "   ✓ newest is $got"
echo ""

echo "✅ TEST 2: a later second beats any suffix of an earlier one"
mk 20261213T110722Z
got="$(newest_copy "$DB")"
want="homeerp_pre_restore_20261213T110722Z"
[[ "$got" == "$want" ]] || { echo "   ✗ FAILED: newest is '$got', expected '$want'"; exit 1; }
echo "   ✓ newest is $got"
echo ""

echo "✅ TEST 3: the recovery listing (same ordering) is newest first"
got="$(adm -c "select datname from pg_database where $(pre_restore_where "$DB") order by $(copy_order)" | sed 's/^/  /')"
want="homeerp_pre_restore_20261213T110722Z
homeerp_pre_restore_20261213T110721Z-100
homeerp_pre_restore_20261213T110721Z-10
homeerp_pre_restore_20261213T110721Z-9
homeerp_pre_restore_20261213T110721Z
homeerp_pre_restore_20261213T110720Z-30"
want="$(printf '%s\n' "$want" | sed 's/^/  /')"
[[ "$got" == "$want" ]] || { echo "   ✗ FAILED: listing order"; echo "$got"; exit 1; }
echo "   ✓ listing order is correct"
echo ""

echo "✅ TEST 4: restore-live.sh picks its copies through newest_copy(), which uses the same ordering"
grep -q 'newest_copy "\$DB"' "$ROOT/deploy/scripts/restore-live.sh" \
  || { echo "   ✗ FAILED: restore-live.sh does not use newest_copy()"; exit 1; }
grep -q 'order by \$(copy_order)' "$ROOT/deploy/scripts/lib.sh" \
  || { echo "   ✗ FAILED: newest_copy() in lib.sh does not use copy_order()"; exit 1; }
echo "   ✓ restore-live.sh uses newest_copy(), ordered by copy_order()"
echo ""

echo "✅ All BKP-021 ordering tests passed!"
