#!/usr/bin/env bash
#
# smoke-test-categorization.sh — regras de categorização, correção de categoria
# com proposta de regra (confirmação humana) e isolamento entre households.
# Todos os dados são inventados.

set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/target-guard.sh"
TARGET="${1:-http://127.0.0.1:3333}"
assert_local_target "$TARGET"
API="$TARGET/api/v1"
JAR="$(mktemp -t homeerp-cat.XXXXXX)"; JAR2="$(mktemp -t homeerp-cat2.XXXXXX)"
trap 'rm -f "$JAR" "$JAR2"' EXIT
GRN=$'\033[0;32m'; RED=$'\033[0;31m'; NC=$'\033[0m'
pass=0; fail=0
check() {
  if [[ "$2" == "$3" ]]; then printf '%s  ok  %s%s (%s)\n' "$GRN" "$NC" "$1" "$3"; pass=$((pass+1))
  else printf '%s FAIL %s%s\n      esperado: %s\n      obtido:   %s\n' "$RED" "$NC" "$1" "$2" "$3"; fail=$((fail+1)); fi
}
call() { local j="$1" m="$2" p="$3" b="${4:-}"; if [[ -n "$b" ]]; then curl -s -b "$j" -c "$j" -X "$m" "$API$p" -H 'Content-Type: application/json' -d "$b"; else curl -s -b "$j" -c "$j" -X "$m" "$API$p"; fi; }
code() { local j="$1" m="$2" p="$3" b="${4:-}"; curl -s -o /dev/null -w '%{http_code}' -b "$j" -X "$m" "$API$p" -H 'Content-Type: application/json' ${b:+--data-raw "$b"}; }
jqv() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const o=JSON.parse(s);const v=$1;console.log(v===undefined||v===null?'':v)}catch(e){console.log('ERRO_JSON')}})"; }

json() { node -e 'const a=process.argv.slice(1),o={};for(let i=0;i<a.length;i+=2)o[a[i]]=a[i+1]=="true"?true:a[i+1]=="false"?false:a[i+1];console.log(JSON.stringify(o))' "$@"; }
reg() { curl -s -c "$1" -X POST "$API/auth/register" -H 'Content-Type: application/json' -d "{\"email\":\"$2-$(date +%s)-$RANDOM@exemplo.local\",\"password\":\"palavra-passe-de-teste-123\",\"displayName\":\"$2\"}" >/dev/null; }
reg "$JAR" cat; reg "$JAR2" outro

ACC=$(call "$JAR" POST /finance/accounts '{"name":"Conta","kind":"ASSET","type":"CHECKING","currency":"EUR","openingBalance":"1000.00","openingBalanceDate":"2026-09-30"}' | jqv "o.id")
CATS=$(call "$JAR" GET /finance/categories/flat)
EXP1=$(echo "$CATS" | jqv "o.filter(c=>c.type==='EXPENSE'&&c.parentId)[0].id")
EXP2=$(echo "$CATS" | jqv "o.filter(c=>c.type==='EXPENSE'&&c.parentId)[1].id")
INC=$(echo "$CATS" | jqv "o.filter(c=>c.type==='INCOME'&&c.parentId)[0].id")
CATS2=$(call "$JAR2" GET /finance/categories/flat)
OTHER_CAT=$(echo "$CATS2" | jqv "o.filter(c=>c.type==='EXPENSE'&&c.parentId)[0].id")

echo "1. Regras (CRUD)"
check "lista inicial vazia" "0" "$(call "$JAR" GET /finance/categorization/rules | jqv "o.length")"
RULE=$(call "$JAR" POST /finance/categorization/rules "$(json pattern "Loja Exemplo" matchType STARTS_WITH categoryId "$EXP1")" | jqv "o.id")
[[ -n "$RULE" ]] || { echo "FALHA: regra de preparação não criada; as verificações de isolamento não teriam alvo" >&2; exit 1; }
check "regra criada" "1" "$(call "$JAR" GET /finance/categorization/rules | jqv "o.length")"
check "padrão curto rejeitado" "400" "$(code "$JAR" POST /finance/categorization/rules "$(json pattern ab categoryId "$EXP1")")"
check "tipo REGEX não suportado" "400" "$(code "$JAR" POST /finance/categorization/rules "$(json pattern abcd matchType REGEX categoryId "$EXP1")")"
check "categoria de outro household rejeitada" "404" "$(code "$JAR" POST /finance/categorization/rules "$(json pattern abcd categoryId "$OTHER_CAT")")"

echo "2. A regra sugere a categoria na importação"
CSV=$'Data;Descricao;Debito;Credito\n02/10/2026;LOJA EXEMPLO 111;10,00;\n03/10/2026;OUTRO SITIO;5,00;'
BODY=$(node -e 'console.log(JSON.stringify({accountId:process.argv[1],filename:"e.csv",content:process.argv[2],mapping:{date:"Data",description:"Descricao",debit:"Debito",credit:"Credito",dateFormat:"DMY",decimalSeparator:","}}))' "$ACC" "$CSV")
P=$(call "$JAR" POST /finance/imports "$BODY")
check "linha que corresponde traz a categoria sugerida" "$EXP1" "$(echo "$P" | jqv "o.records[0].suggestedCategoryId")"
check "linha sem regra não traz sugestão" "" "$(echo "$P" | jqv "o.records[1].suggestedCategoryId")"
SEL=$(node -e 'const r=JSON.parse(process.argv[1]).records;console.log(JSON.stringify({selections:r.map(x=>({recordId:x.id,categoryId:process.argv[2]}))}))' "$P" "$EXP1")
call "$JAR" POST "/finance/imports/$(echo "$P" | jqv "o.batchId")/confirm" "$SEL" >/dev/null
TXS=$(call "$JAR" GET '/finance/transactions?limit=50')
TX=$(echo "$TXS" | jqv "o.items.find(t=>t.description.startsWith('OUTRO')).id")
[[ -n "$TX" ]] || { echo "FALHA: transação de preparação não encontrada; as verificações de isolamento não teriam alvo" >&2; exit 1; }

echo "3. Corrigir a categoria + proposta de regra"
check "recategorizar" "200" "$(code "$JAR" PATCH "/finance/transactions/$TX/category" "$(json categoryId "$EXP2")")"
check "categoria alterada" "$EXP2" "$(call "$JAR" GET '/finance/transactions?limit=50' | jqv "o.items.find(t=>t.id==='$TX').category.id")"
check "montante intacto" "5.000000" "$(call "$JAR" GET '/finance/transactions?limit=50' | jqv "o.items.find(t=>t.id==='$TX').amount")"
check "categoria de receita numa despesa rejeitada" "400" "$(code "$JAR" PATCH "/finance/transactions/$TX/category" "$(json categoryId "$INC")")"
PROP=$(call "$JAR" GET "/finance/transactions/$TX/rule-proposal")
check "proposta de padrão" "outro sitio" "$(echo "$PROP" | jqv "o.proposal.pattern")"
check "proposta não cria regra sozinha" "1" "$(call "$JAR" GET /finance/categorization/rules | jqv "o.length")"
check "confirmação humana cria a regra" "1" "$(call "$JAR" POST /finance/categorization/rules "$(json pattern "outro sitio" matchType STARTS_WITH categoryId "$EXP2")" | jqv "o.id?1:0")"
# Primeiro o código (um 404 ou 500 em JSON sem o campo não pode contar como «sem proposta», L12-13).
check "já coberta: pedido responde 200" "200" "$(code "$JAR" GET "/finance/transactions/$TX/rule-proposal")"
check "já coberta: sem nova proposta" "sem" "$(call "$JAR" GET "/finance/transactions/$TX/rule-proposal" | jqv "o.proposal==null?'sem':'com'")"
check "desativar regra" "204" "$(code "$JAR" PATCH "/finance/categorization/rules/$RULE" "$(json isActive false)")"
P=$(call "$JAR" POST /finance/imports "$BODY")
check "regra desativada não sugere" "" "$(echo "$P" | jqv "o.records[0].suggestedCategoryId")"

echo "4. Isolamento entre households"
check "outro household não vê regras" "0" "$(call "$JAR2" GET /finance/categorization/rules | jqv "o.length")"
check "não altera regra alheia" "404" "$(code "$JAR2" PATCH "/finance/categorization/rules/$RULE" "$(json isActive true)")"
check "não apaga regra alheia" "404" "$(code "$JAR2" DELETE "/finance/categorization/rules/$RULE")"
check "não recategoriza transação alheia" "404" "$(code "$JAR2" PATCH "/finance/transactions/$TX/category" "$(json categoryId "$OTHER_CAT")")"
check "não vê proposta de transação alheia" "404" "$(code "$JAR2" GET "/finance/transactions/$TX/rule-proposal")"
check "apagar regra própria" "204" "$(code "$JAR" DELETE "/finance/categorization/rules/$RULE")"

echo
if [[ $fail -eq 0 ]]; then printf '%s%d verificações passaram, 0 falhas%s\n' "$GRN" "$pass" "$NC"; exit 0
else printf '%s%d passaram, %d FALHARAM%s\n' "$RED" "$pass" "$fail" "$NC"; exit 1; fi
