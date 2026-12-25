#!/usr/bin/env bash
#
# smoke-test-investments.sh — cadastro de carteiras e ativos (incremento 1),
# contra a API real e com dois households (isolamento).
#
# Dados exclusivamente fictícios. Usar uma base descartável (nunca a de uso real).
# Uso: scripts/smoke-test-account-card-management.sh [http://127.0.0.1:3333]

set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/target-guard.sh"
TARGET="${1:-http://127.0.0.1:3333}"
assert_local_target "$TARGET"
API="$TARGET/api/v1"
JA="$(mktemp -t homeerp-ja.XXXXXX)"; JB="$(mktemp -t homeerp-jb.XXXXXX)"
trap 'rm -f "$JA" "$JB"' EXIT

GRN=$'\033[0;32m'; RED=$'\033[0;31m'; NC=$'\033[0m'
pass=0; fail=0
check() {
  if [[ "$2" == "$3" ]]; then printf '%s  ok  %s%s (%s)\n' "$GRN" "$NC" "$1" "$3"; pass=$((pass+1))
  else printf '%s FAIL %s%s\n      esperado: %s\n      obtido:   %s\n' "$RED" "$NC" "$1" "$2" "$3"; fail=$((fail+1)); fi
}
# api <jar> <method> <path> [body] -> corpo; o código HTTP fica em $CODE
api() {
  local jar="$1" method="$2" path="$3" body="${4:-}" out
  if [[ -n "$body" ]]; then
    out=$(curl -s -w '\n%{http_code}' -b "$jar" -c "$jar" -X "$method" "$API$path" -H 'Content-Type: application/json' -d "$body")
  else
    out=$(curl -s -w '\n%{http_code}' -b "$jar" -c "$jar" -X "$method" "$API$path")
  fi
  CODE="${out##*$'\n'}"; printf '%s' "${out%$'\n'*}"
}
jqv() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const o=JSON.parse(s);const v=$1;console.log(v===undefined?'':v)}catch(e){console.log('')}})"; }

# need_id <rótulo> <código> <id>: sem o recurso criado, os 404 e as listas vazias seguintes não provariam isolamento.
need_id() {
  check "$1: criado" 201 "$2"
  [[ "$2" == 201 && "$3" =~ ^[0-9a-f-]{36}$ ]] && return
  printf '%sABORTADO%s: %s não foi criado; as verificações seguintes não teriam significado.\n' "$RED" "$NC" "$1"; exit 1
}

register() {
  curl -s -o /dev/null -w '%{http_code}' -b "$1" -c "$1" -X POST "$API/auth/register" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$2\",\"password\":\"palavra-passe-de-teste-123\",\"displayName\":\"Teste\",\"householdName\":\"$3\",\"baseCurrency\":\"EUR\"}"
}
echo "== Smoke: gestão de contas e cartões =="
S="$(date +%s)"
echo "== Smoke: cadastro de investimentos =="
S="$(date +%s)"
check "registo A" 201 "$(register "$JA" "inv-a-$S@exemplo.local" "Casa A")"
check "registo B" 201 "$(register "$JB" "inv-b-$S@exemplo.local" "Casa B")"
api "$JA" GET /finance/investments/portfolios >/dev/null; JAU=$CODE
check "A autenticado lista carteiras" 200 "$JAU"
check "sem sessão: 401" 401 "$(curl -s -o /dev/null -w '%{http_code}' "$API/finance/investments/portfolios")"
check "sem instituições num household novo" 0 "$(api "$JA" GET /finance/investments/institutions | jqv o.length)"

echo; echo "1. Carteiras"
T="$(mktemp -t homeerp-inv.XXXXXX)"; trap 'rm -f "$JA" "$JB" "$T"' EXIT
# O código HTTP perde-se dentro de $(...): capturar o corpo por ficheiro.
api "$JA" POST /finance/investments/portfolios '{"name":"Carteira Ficticia"}' >"$T"; P=$(<"$T")
PID=$(echo "$P" | jqv o.id); need_id "carteira de A" "$CODE" "$PID"
check "moeda BRL" BRL "$(echo "$P" | jqv o.currency)"
api "$JA" POST /finance/investments/portfolios '{"name":"Carteira Ficticia"}' >/dev/null; check "nome duplicado: 409" 409 "$CODE"
api "$JA" POST /finance/investments/portfolios '{"name":"   "}' >/dev/null; check "nome em branco: 400" 400 "$CODE"
api "$JA" POST /finance/investments/portfolios '{"name":"X","currency":"USD"}' >/dev/null; check "moeda não aceite no corpo (whitelist)" 400 "$CODE"
api "$JA" POST /finance/investments/portfolios '{"name":"X","holderPersonId":"00000000-0000-4000-8000-000000000000"}' >/dev/null; check "titular inexistente ou de outro household" 404 "$CODE"
api "$JA" POST /finance/investments/portfolios '{"name":"Y","institutionId":"00000000-0000-4000-8000-000000000000"}' >/dev/null; check "instituição inexistente: 404" 404 "$CODE"
api "$JA" PATCH "/finance/investments/portfolios/$PID" '{"name":"Carteira Renomeada"}' >/dev/null; check "editar nome" 200 "$CODE"
api "$JA" PATCH "/finance/investments/portfolios/$PID" '{"currency":"EUR"}' >/dev/null; check "moeda imutável" 400 "$CODE"
api "$JA" POST "/finance/investments/portfolios/$PID/archive" >/dev/null; check "arquivar" 201 "$CODE"
api "$JA" POST "/finance/investments/portfolios/$PID/archive" >/dev/null; check "arquivar duas vezes: 400" 400 "$CODE"
check "arquivada continua legível" ARCHIVED "$(api "$JA" GET "/finance/investments/portfolios/$PID" | jqv o.status)"
check "filtro por estado" 1 "$(api "$JA" GET '/finance/investments/portfolios?status=ARCHIVED' | jqv o.length)"
api "$JA" POST "/finance/investments/portfolios/$PID/reactivate" >/dev/null; check "reativar" 201 "$CODE"

echo; echo "2. Ativos"
api "$JA" POST /finance/investments/assets '{"assetClass":"ACAO","name":"Sem ticker"}' >/dev/null; check "ação sem código: 400" 400 "$CODE"
api "$JA" POST /finance/investments/assets '{"assetClass":"ACAO","code":"PET R4","name":"Ticker invalido"}' >/dev/null; check "ticker inválido: 400" 400 "$CODE"
api "$JA" POST /finance/investments/assets '{"assetClass":"ACAO","code":"ficx3","name":"Acao Ficticia"}' >"$T"; A=$(<"$T")
AID=$(echo "$A" | jqv o.id); need_id "ativo de A" "$CODE" "$AID"
check "ticker em maiúsculas" FICX3 "$(echo "$A" | jqv o.code)"
check "ativo em BRL" BRL "$(echo "$A" | jqv o.currency)"
api "$JA" POST /finance/investments/assets '{"assetClass":"ACAO","code":"FICX3","name":"Duplicado"}' >/dev/null; check "código duplicado: 409" 409 "$CODE"
api "$JA" POST /finance/investments/assets '{"assetClass":"ACAO","code":"FICX4","name":"Com vencimento","maturityDate":"2030-01-01"}' >/dev/null; check "vencimento em ação: 400" 400 "$CODE"
api "$JA" POST /finance/investments/assets '{"assetClass":"CDB","name":"CDB Ficticio","issuer":"Banco Ficticio","maturityDate":"2031-05-20","indexer":"CDI","rateNote":"102% do CDI"}' >/dev/null; check "criar CDB" 201 "$CODE"
api "$JA" POST /finance/investments/assets '{"assetClass":"CDB","name":"CDB sem codigo 2"}' >/dev/null; check "dois CDB sem código" 201 "$CODE"
api "$JA" POST /finance/investments/assets '{"assetClass":"FII","code":"FICF11","name":"FII Ficticio"}' >/dev/null; check "criar FII" 201 "$CODE"
api "$JA" POST /finance/investments/assets '{"assetClass":"BITCOIN","name":"x"}' >/dev/null; check "classe inexistente: 400" 400 "$CODE"
check "filtrar por classe" 2 "$(api "$JA" GET '/finance/investments/assets?class=CDB' | jqv o.length)"
check "pesquisa por texto" 1 "$(api "$JA" GET '/finance/investments/assets?q=ficx3' | jqv o.length)"
api "$JA" PATCH "/finance/investments/assets/$AID" '{"name":"Acao Renomeada"}' >/dev/null; check "editar nome" 200 "$CODE"
api "$JA" PATCH "/finance/investments/assets/$AID" '{"code":"OUTRO1"}' >/dev/null; check "código imutável" 400 "$CODE"
api "$JA" PATCH "/finance/investments/assets/$AID" '{"assetClass":"FII"}' >/dev/null; check "classe imutável" 400 "$CODE"
api "$JA" PATCH "/finance/investments/assets/$AID" '{"indexer":"CDI"}' >/dev/null; check "indexador em ação: 400" 400 "$CODE"
api "$JA" POST "/finance/investments/assets/$AID/archive" >/dev/null; check "arquivar ativo" 201 "$CODE"
api "$JA" POST /finance/investments/assets '{"assetClass":"ACAO","code":"FICX3","name":"Recriar"}' >/dev/null; check "código arquivado continua reservado" 409 "$CODE"
api "$JA" POST "/finance/investments/assets/$AID/reactivate" >/dev/null; check "reativar ativo" 201 "$CODE"

echo; echo "3. Isolamento: household B sobre recursos de A"
api "$JB" GET "/finance/investments/portfolios/$PID" >/dev/null; check "B não lê carteira de A" 404 "$CODE"
api "$JB" PATCH "/finance/investments/portfolios/$PID" '{"name":"hack"}' >/dev/null; check "B não edita carteira" 404 "$CODE"
api "$JB" POST "/finance/investments/portfolios/$PID/archive" >/dev/null; check "B não arquiva carteira" 404 "$CODE"
api "$JB" GET "/finance/investments/assets/$AID" >/dev/null; check "B não lê ativo de A" 404 "$CODE"
api "$JB" PATCH "/finance/investments/assets/$AID" '{"name":"hack"}' >/dev/null; check "B não edita ativo" 404 "$CODE"
api "$JB" POST "/finance/investments/assets/$AID/archive" >/dev/null; check "B não arquiva ativo" 404 "$CODE"
check "lista de B sem carteiras de A" 0 "$(api "$JB" GET /finance/investments/portfolios | jqv o.length)"
check "lista de B sem ativos de A" 0 "$(api "$JB" GET /finance/investments/assets | jqv o.length)"
api "$JB" POST /finance/investments/portfolios '{"name":"Carteira Renomeada"}' >/dev/null; check "B pode usar o mesmo nome" 201 "$CODE"
check "carteira de A intacta" "Carteira Renomeada" "$(api "$JA" GET "/finance/investments/portfolios/$PID" | jqv o.name)"
check "ativo de A intacto" "Acao Renomeada" "$(api "$JA" GET "/finance/investments/assets/$AID" | jqv o.name)"

echo; echo "4. O ledger não foi tocado"
check "sem contas criadas" 0 "$(api "$JA" GET /finance/accounts | jqv o.length)"
check "sem transações" 0 "$(api "$JA" GET '/finance/transactions?limit=50' | jqv "(o.items||o).length")"

echo; printf 'Resultado: %s passaram, %s falharam\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
