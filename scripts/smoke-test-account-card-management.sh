#!/usr/bin/env bash
#
# smoke-test-account-card-management.sh — editar, arquivar e reativar contas e
# cartões, contra a API real e com dois households (isolamento).
#
# Dados exclusivamente fictícios. Usar uma base descartável (nunca a de uso real).
# Uso: scripts/smoke-test-account-card-management.sh [http://127.0.0.1:3333]

set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/target-guard.sh"
source "$(dirname "${BASH_SOURCE[0]}")/lib/money-key.sh"
TARGET="${1:-http://127.0.0.1:3333}"
assert_local_target "$TARGET"
API="$TARGET/api/v1"
JA="$(mktemp -t homeerp-ja.XXXXXX)"; JB="$(mktemp -t homeerp-jb.XXXXXX)"
T="$(mktemp -t homeerp-body.XXXXXX)"
trap 'rm -f "$JA" "$JB" "$T"' EXIT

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
    out=$(curl -s -w '\n%{http_code}' -b "$jar" -c "$jar" -X "$method" "$API$path" -H 'Content-Type: application/json' -d "$(keyed "$path" "$body")")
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
RA=$(register "$JA" "smoke-a-$S@exemplo.local" "Casa A"); RB=$(register "$JB" "smoke-b-$S@exemplo.local" "Casa B")
check "registo A" 201 "$RA"; check "registo B" 201 "$RB"

CAT=$(api "$JA" GET /finance/categories/flat | jqv "(o.find(c=>c.name==='Supermercado')||{}).id")

echo; echo "1. Conta: editar"
# O código HTTP perde-se dentro de $(...): capturar o corpo por ficheiro.
api "$JA" POST /finance/accounts '{"name":"Conta Smoke","kind":"ASSET","type":"CHECKING","currency":"EUR","openingBalance":"100.00"}' >"$T"; ACC=$(jqv o.id <"$T"); need_id "conta de A" "$CODE" "$ACC"
api "$JA" PATCH "/finance/accounts/$ACC" '{"name":"Conta Renomeada","notes":"ficticia"}' >/dev/null; check "PATCH 200" 200 "$CODE"
api "$JA" PATCH "/finance/accounts/$ACC" '{"currency":"USD","openingBalance":"999"}' >/dev/null; check "campos imutáveis rejeitados (whitelist)" 400 "$CODE"
api "$JA" PATCH "/finance/accounts/$ACC" '{"status":"CLOSED"}' >/dev/null; check "status já não passa pelo PATCH" 400 "$CODE"
api "$JA" PATCH "/finance/accounts/$ACC" '{"name":"   "}' >/dev/null; check "nome em branco rejeitado" 400 "$CODE"
check "nome persistido" "Conta Renomeada" "$(api "$JA" GET /finance/accounts | jqv "o.find(a=>a.id==='$ACC').name")"

echo; echo "2. Conta: movimento, arquivar, recusar, reativar"
api "$JA" POST /finance/transactions/expense "{\"accountId\":\"$ACC\",\"categoryId\":\"$CAT\",\"amount\":\"10.00\",\"currency\":\"EUR\",\"date\":\"2026-11-10\",\"description\":\"Compra\"}" >/dev/null; check "despesa em conta ativa" 201 "$CODE"
api "$JA" POST "/finance/accounts/$ACC/archive" >/dev/null; check "arquivar" 201 "$CODE"
check "arquivar duas vezes recusado" 400 "$(api "$JA" POST "/finance/accounts/$ACC/archive" >/dev/null; echo $CODE)"
L=$(api "$JA" GET /finance/accounts)
check "estado ARCHIVED na listagem" ARCHIVED "$(echo "$L" | jqv "o.find(a=>a.id==='$ACC').status")"
check "saldo preservado" "90.000000" "$(echo "$L" | jqv "o.find(a=>a.id==='$ACC').balance")"
api "$JA" POST /finance/transactions/expense "{\"accountId\":\"$ACC\",\"categoryId\":\"$CAT\",\"amount\":\"1.00\",\"currency\":\"EUR\",\"date\":\"2026-11-10\",\"description\":\"x\"}" >/dev/null
check "despesa em conta arquivada recusada" 400 "$CODE"
api "$JA" POST /finance/imports "{\"accountId\":\"$ACC\",\"filename\":\"x.csv\",\"content\":\"date,description,amount\\n2026-11-01,Loja,-5.00\\n\",\"mapping\":{\"date\":\"date\",\"description\":\"description\",\"amount\":\"amount\"}}" >/dev/null
check "importação CSV em conta arquivada recusada" 400 "$CODE"
check "histórico consultável" 1 "$(api "$JA" GET "/finance/transactions?limit=50" | jqv "(o.items||o).filter(t=>JSON.stringify(t).includes('$ACC')||t.accounts&&t.accounts.some(a=>a.id==='$ACC')).length")"
api "$JA" POST "/finance/accounts/$ACC/reactivate" >/dev/null; check "reativar" 201 "$CODE"
api "$JA" POST /finance/transactions/expense "{\"accountId\":\"$ACC\",\"categoryId\":\"$CAT\",\"amount\":\"5.00\",\"currency\":\"EUR\",\"date\":\"2026-11-10\",\"description\":\"y\"}" >/dev/null
check "despesa após reativar" 201 "$CODE"

echo; echo "3. Isolamento: household B sobre a conta de A"
api "$JB" PATCH "/finance/accounts/$ACC" '{"name":"hack"}' >/dev/null; check "B não edita" 404 "$CODE"
api "$JB" POST "/finance/accounts/$ACC/archive" >/dev/null; check "B não arquiva" 404 "$CODE"
api "$JB" POST "/finance/accounts/$ACC/reactivate" >/dev/null; check "B não reativa" 404 "$CODE"
check "conta intacta" ACTIVE "$(api "$JA" GET /finance/accounts | jqv "o.find(a=>a.id==='$ACC').status")"
check "A vê a sua conta" 1 "$(api "$JA" GET /finance/accounts | jqv "o.filter(a=>a.id==='$ACC').length")"
check "B não vê contas de A" 0 "$(api "$JB" GET /finance/accounts | jqv "o.filter(a=>a.id==='$ACC').length")"

echo; echo "4. Cartão: editar, dívida, arquivar, pagar, reativar"
api "$JA" POST /finance/cards "{\"name\":\"Visa Smoke\",\"currency\":\"EUR\",\"closingDay\":25,\"dueDay\":8,\"creditLimit\":\"500.00\",\"paymentAccountId\":\"$ACC\"}" >"$T"; CARD=$(jqv o.id <"$T"); need_id "cartão de A" "$CODE" "$CARD"
api "$JA" POST /finance/transactions/expense "{\"cardId\":\"$CARD\",\"categoryId\":\"$CAT\",\"amount\":\"80.00\",\"currency\":\"EUR\",\"date\":\"2026-11-10\",\"description\":\"Cartao\"}" >/dev/null; check "compra no cartão" 201 "$CODE"
api "$JA" PATCH "/finance/cards/$CARD" '{"name":"Visa Renomeado","creditLimit":"900.00"}' >/dev/null; check "editar cartão" 200 "$CODE"
api "$JA" PATCH "/finance/cards/$CARD" '{"closingDay":10}' >/dev/null; check "dia de fecho não editável" 400 "$CODE"
api "$JA" PATCH "/finance/cards/$CARD" '{"currency":"BRL"}' >/dev/null; check "moeda não editável" 400 "$CODE"
C=$(api "$JA" GET /finance/cards)
check "dívida inalterada pela edição" "80.000000" "$(echo "$C" | jqv "o.find(c=>c.id==='$CARD').currentDebt")"
check "disponível recalculado com novo limite" "820.000000" "$(echo "$C" | jqv "o.find(c=>c.id==='$CARD').availableLimit")"
STMT=$(api "$JA" GET "/finance/cards/$CARD/statements" | jqv "o[0].id")
api "$JA" POST "/finance/cards/$CARD/archive" >/dev/null; check "arquivar cartão" 201 "$CODE"
check "conta de passivo arquivada também" ARCHIVED "$(api "$JA" GET /finance/accounts | jqv "(o.find(a=>a.name==='Visa Renomeado')||{}).status")"
api "$JA" POST /finance/transactions/expense "{\"cardId\":\"$CARD\",\"categoryId\":\"$CAT\",\"amount\":\"5.00\",\"currency\":\"EUR\",\"date\":\"2026-11-10\",\"description\":\"x\"}" >/dev/null
check "compra em cartão arquivado recusada" 400 "$CODE"
api "$JB" POST "/finance/cards/$CARD/archive" >/dev/null; check "B não arquiva cartão de A" 404 "$CODE"
api "$JB" PATCH "/finance/cards/$CARD" '{"name":"hack"}' >/dev/null; check "B não edita cartão de A" 404 "$CODE"
api "$JB" GET "/finance/cards/$CARD/statements" >/dev/null; check "B não lê faturas de A" 404 "$CODE"
api "$JA" POST /finance/transactions/card-payment "{\"cardId\":\"$CARD\",\"fromAccountId\":\"$ACC\",\"amount\":\"80.00\",\"date\":\"2026-11-12\",\"statementId\":\"$STMT\"}" >/dev/null
check "pagamento de cartão arquivado permitido" 201 "$CODE"
check "dívida liquidada" "0.000000" "$(api "$JA" GET /finance/cards | jqv "o.find(c=>c.id==='$CARD').currentDebt")"
check "fatura PAID" PAID "$(api "$JA" GET "/finance/cards/$CARD/statements" | jqv "o[0].status")"
api "$JA" POST "/finance/cards/$CARD/reactivate" >/dev/null; check "reativar cartão" 201 "$CODE"
check "conta de passivo reativada" ACTIVE "$(api "$JA" GET /finance/accounts | jqv "(o.find(a=>a.name==='Visa Renomeado')||{}).status")"

echo; printf 'Resultado: %s passaram, %s falharam\n' "$pass" "$fail"
[[ "$fail" -eq 0 ]]
