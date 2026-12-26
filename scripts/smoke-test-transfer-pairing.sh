#!/usr/bin/env bash
#
# smoke-test-transfer-pairing.sh — emparelhar transferências entre contas do
# casal (EUR) e Brasil–Portugal (BRL/EUR), com confirmação humana, sem dupla
# contagem e com isolamento entre households. Dados inventados.

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/target-guard.sh"
source "$(dirname "${BASH_SOURCE[0]}")/lib/money-key.sh"
TARGET="${1:-http://127.0.0.1:3333}"
assert_local_target "$TARGET"
API="$TARGET/api/v1"
JAR="$(mktemp -t homeerp-tp.XXXXXX)"; JAR2="$(mktemp -t homeerp-tp2.XXXXXX)"
trap 'rm -f "$JAR" "$JAR2"' EXIT
GRN=$'\033[0;32m'; RED=$'\033[0;31m'; NC=$'\033[0m'
pass=0; fail=0
check() { if [[ "$2" == "$3" ]]; then printf '%s  ok  %s%s (%s)\n' "$GRN" "$NC" "$1" "$3"; pass=$((pass+1)); else printf '%s FAIL %s%s\n      esperado: %s\n      obtido:   %s\n' "$RED" "$NC" "$1" "$2" "$3"; fail=$((fail+1)); fi; }
call() { local j="$1" m="$2" p="$3" b="${4:-}"; if [[ -n "$b" ]]; then curl -s -b "$j" -c "$j" -X "$m" "$API$p" -H 'Content-Type: application/json' --data-raw "$(keyed "$p" "$b")"; else curl -s -b "$j" -c "$j" -X "$m" "$API$p"; fi; }
code() { local j="$1" m="$2" p="$3" b="${4:-}"; curl -s -o /dev/null -w '%{http_code}' -b "$j" -X "$m" "$API$p" -H 'Content-Type: application/json' ${b:+--data-raw "$(keyed "$p" "$b")"}; }
jqv() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const o=JSON.parse(s);const v=$1;console.log(v===undefined||v===null?'':v)}catch(e){console.log('ERRO_JSON')}})"; }
json() { node -e 'const a=process.argv.slice(1),o={};for(let i=0;i<a.length;i+=2)o[a[i]]=a[i+1];console.log(JSON.stringify(o))' "$@"; }
# Um saldo vazio não é zero: fica «vazio» e a verificação falha (L12-12).
num() { [[ -n "$1" ]] || { echo "vazio"; return; }; node -e "console.log(Number(process.argv[1]).toFixed(4))" "$1"; }
reg() { curl -s -c "$1" -X POST "$API/auth/register" -H 'Content-Type: application/json' -d "{\"email\":\"$2-$(date +%s)-$RANDOM@exemplo.local\",\"password\":\"palavra-passe-de-teste-123\",\"displayName\":\"$2\"}" >/dev/null; }
reg "$JAR" tp; reg "$JAR2" outro

mk() { call "$JAR" POST /finance/accounts "$(node -e 'console.log(JSON.stringify({name:process.argv[1],kind:"ASSET",type:"CHECKING",currency:process.argv[2],openingBalance:"1000.00",openingBalanceDate:"2026-09-30"}))' "$1" "$2")" | jqv "o.id"; }
A=$(mk "Conta dele" EUR); B=$(mk "Conta dela" EUR); BB=$(mk "BB Corrente" BRL); MIL=$(mk "Millennium" EUR)
CATS=$(call "$JAR" GET /finance/categories/flat)
EXP=$(echo "$CATS" | jqv "o.filter(c=>c.type==='EXPENSE'&&c.parentId)[0].id")
INC=$(echo "$CATS" | jqv "o.filter(c=>c.type==='INCOME'&&c.parentId)[0].id")

expense() { call "$JAR" POST /finance/transactions/expense "$(node -e 'console.log(JSON.stringify({accountId:process.argv[1],categoryId:process.argv[2],amount:process.argv[3],currency:process.argv[4],date:process.argv[5],description:process.argv[6]}))' "$1" "$EXP" "$2" "$3" "$4" "$5")" | jqv "o.id"; }
income() { call "$JAR" POST /finance/transactions/income "$(node -e 'console.log(JSON.stringify({accountId:process.argv[1],categoryId:process.argv[2],amount:process.argv[3],currency:process.argv[4],date:process.argv[5],description:process.argv[6]}))' "$1" "$INC" "$2" "$3" "$4" "$5")" | jqv "o.id"; }

# Par claro entre as contas do casal, e um par ambíguo (dois créditos iguais).
D1=$(expense "$A" 200.00 EUR 2026-10-10 "TRF PARA ELA")
C1=$(income "$B" 200.00 EUR 2026-10-11 "TRF DE ELE")
D2=$(expense "$A" 50.00 EUR 2026-10-20 "TRF 50")
C2a=$(income "$B" 50.00 EUR 2026-10-20 "RECEBIDO 50 A")
C2b=$(income "$B" 50.00 EUR 2026-10-21 "RECEBIDO 50 B")
# Brasil–Portugal: 1000 BRL → 158 EUR; só aparece com taxa de relatório.
D3=$(expense "$BB" 1000.00 BRL 2026-10-25 "TED PARA PORTUGAL")
C3=$(income "$MIL" 158.00 EUR 2026-10-27 "TRANSF DO BRASIL")

echo "1. Candidatos"
R=$(call "$JAR" GET '/finance/transfers/candidates?from=2026-10-01&to=2026-10-31')
check "sem taxa: só os pares em EUR (clara + 2 ambíguas)" "3" "$(echo "$R" | jqv "o.candidates.length")"
check "câmbio ausente: nota explicativa" "1" "$(echo "$R" | jqv "o.crossCurrencyNote?1:0")"
check "par ambíguo sinalizado" "2" "$(echo "$R" | jqv "o.candidates.filter(c=>c.ambiguous).length")"
check "par claro não é ambíguo" "false" "$(echo "$R" | jqv "o.candidates.find(c=>c.debit.transactionId==='$D1').ambiguous")"
call "$JAR" POST /finance/exchange-rates "$(json fromCurrency BRL toCurrency EUR rate 0.16 referenceDate 2026-10-20 source "valor sintético de teste")" >/dev/null
R=$(call "$JAR" GET '/finance/transfers/candidates?from=2026-10-01&to=2026-10-31')
check "com taxa de relatório: aparece o par BRL/EUR" "1" "$(echo "$R" | jqv "o.candidates.filter(c=>c.crossCurrency).length")"
check "taxa efetiva implícita 0.158" "0.1580" "$(num "$(echo "$R" | jqv "o.candidates.find(c=>c.crossCurrency).impliedRate")")"

echo "2. Antes de confirmar nada muda"
check "antes: as 4 entradas em EUR contam como receita (200+50+50+158)" "458.0000" "$(num "$(call "$JAR" GET '/finance/reports/monthly?month=2026-10-15' | jqv "o.byCurrency.find(c=>c.currency==='EUR').income")")"

echo "3. Confirmação humana"
check "regras: contas iguais recusadas" "400" "$(code "$JAR" POST /finance/transfers/pair "$(json debitTransactionId "$D1" creditTransactionId "$D1")")"
check "montantes diferentes recusados" "400" "$(code "$JAR" POST /finance/transfers/pair "$(json debitTransactionId "$D1" creditTransactionId "$C2a")")"
# «201 id» só quando a API criou o par: um erro, mesmo em texto simples, mostra o código e não conta como confirmado.
pair() {
  local out; out="$(curl -s -w '\n%{http_code}' -b "$JAR" -X POST "$API/finance/transfers/pair" -H 'Content-Type: application/json' --data-raw "$(json debitTransactionId "$1" creditTransactionId "$2")")"
  printf '%s %s' "${out##*$'\n'}" "$(printf '%s' "${out%$'\n'*}" | jqv "/^[0-9a-f-]{36}\$/.test(o.transferId)?'id':'sem id'")"
}
check "par claro confirmado" "201 id" "$(pair "$D1" "$C1")"
check "par BRL/EUR confirmado" "201 id" "$(pair "$D3" "$C3")"
check "par já usado não repete" "400" "$(code "$JAR" POST /finance/transfers/pair "$(json debitTransactionId "$D1" creditTransactionId "$C1")")"

echo "4. Resultado"
ACCS=$(call "$JAR" GET /finance/accounts)
bal() { echo "$ACCS" | jqv "o.find(a=>a.id==='$1').balance"; }
check "Conta dele: 1000 − 200 − 50" "750.0000" "$(num "$(bal "$A")")"
check "Conta dela: 1000 + 200 + 50 + 50" "1300.0000" "$(num "$(bal "$B")")"
check "BB: 1000 − 1000" "0.0000" "$(num "$(bal "$BB")")"
check "Millennium: 1000 + 158" "1158.0000" "$(num "$(bal "$MIL")")"
TXS=$(call "$JAR" GET '/finance/transactions?limit=100')
check "2 transferências criadas" "2" "$(echo "$TXS" | jqv "o.items.filter(t=>t.kind==='TRANSFER').length")"
check "originais canceladas (não listadas como ativas)" "0" "$(echo "$TXS" | jqv "o.items.filter(t=>['$D1','$C1','$D3','$C3'].includes(t.id)&&t.status!=='CANCELLED').length")"
R=$(call "$JAR" GET '/finance/reports/monthly?month=2026-10-15')
check "EUR receitas só as não emparelhadas (50+50)" "100.0000" "$(num "$(echo "$R" | jqv "o.byCurrency.find(c=>c.currency==='EUR').income")")"
check "EUR despesas só a não emparelhada (50)" "50.0000" "$(num "$(echo "$R" | jqv "o.byCurrency.find(c=>c.currency==='EUR').expenses")")"
check "BRL sem despesa (a TED é transferência)" "" "$(echo "$R" | jqv "(o.byCurrency.find(c=>c.currency==='BRL')||{}).expenses")"
check "par já tratado deixa de ser candidato" "2" "$(call "$JAR" GET '/finance/transfers/candidates?from=2026-10-01&to=2026-10-31' | jqv "o.candidates.length")"

echo "5. Isolamento"
check "outro household não vê candidatos" "0" "$(call "$JAR2" GET '/finance/transfers/candidates?from=2026-10-01&to=2026-10-31' | jqv "o.candidates.length")"
check "outro household não emparelha transações alheias" "404" "$(code "$JAR2" POST /finance/transfers/pair "$(json debitTransactionId "$D2" creditTransactionId "$C2a")")"

echo
if [[ $fail -eq 0 ]]; then printf '%s%d verificações passaram, 0 falhas%s\n' "$GRN" "$pass" "$NC"; exit 0
else printf '%s%d passaram, %d FALHARAM%s\n' "$RED" "$pass" "$fail" "$NC"; exit 1; fi
