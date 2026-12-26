#!/usr/bin/env bash
#
# smoke-test-import.sh — importação de extrato com deduplicação.
#
# O que interessa provar: nada é persistido antes da confirmação, e reimportar o
# mesmo ficheiro não cria dezenas de lançamentos repetidos.

set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/target-guard.sh"
TARGET="${1:-http://127.0.0.1:3333}"
assert_local_target "$TARGET"
API="$TARGET/api/v1"
JAR="$(mktemp -t homeerp-import.XXXXXX)"
trap 'rm -f "$JAR" "${JAR2:-}"' EXIT

GRN=$'\033[0;32m'; RED=$'\033[0;31m'; NC=$'\033[0m'
pass=0; fail=0

check() {
  local label="$1" expected="$2" actual="$3"
  if [[ "$expected" == "$actual" ]]; then
    printf '%s  ok  %s%s (%s)\n' "$GRN" "$NC" "$label" "$actual"; pass=$((pass+1))
  else
    printf '%s FAIL %s%s\n      esperado: %s\n      obtido:   %s\n' "$RED" "$NC" "$label" "$expected" "$actual"; fail=$((fail+1))
  fi
}

api() {
  local method="$1" path="$2" body="${3:-}"
  if [[ -n "$body" ]]; then
    curl -s -b "$JAR" -c "$JAR" -X "$method" "$API$path" -H 'Content-Type: application/json' -d "$body"
  else
    curl -s -b "$JAR" -c "$JAR" -X "$method" "$API$path"
  fi
}

jqv() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const o=JSON.parse(s);const v=$1;console.log(v===undefined||v===null?'':v)}catch(e){console.log('ERRO_JSON')}})"; }

echo "=============================================="
echo " Home ERP — importação e deduplicação"
echo "=============================================="
echo

EMAIL="import-$(date +%s)@exemplo.local"
curl -s -c "$JAR" -X POST "$API/auth/register" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"palavra-passe-de-teste-123\",\"displayName\":\"Import\"}" >/dev/null

ACC=$(api POST /finance/accounts '{"name":"Conta Corrente","kind":"ASSET","type":"CHECKING","currency":"EUR","openingBalance":"1000.00"}')
ACC_ID=$(echo "$ACC" | jqv "o.id")
CATS=$(api GET /finance/categories/flat)
CAT=$(echo "$CATS" | jqv "(o.find(c=>c.name==='Supermercado')||{}).id")
# Money in takes a category of income.
INCOME_CAT=$(echo "$CATS" | jqv "(o.find(c=>c.type==='INCOME'&&c.parentId)||{}).id")

# Extrato realista: separador ponto e vírgula, data DMY, vírgula decimal,
# colunas de débito e crédito separadas, descrição com aspas.
CSV='Data;Descricao;Debito;Credito
15/08/2026;"COMPRA CONTINENTE, LISBOA";45,20;
16/08/2026;PAG NETFLIX;13,99;
17/08/2026;TRANSFERENCIA RECEBIDA;;250,00
18/08/2026;"LEVANTAMENTO ATM";60,00;
32/08/2026;DATA INVALIDA;10,00;'

BODY=$(node -e '
const csv = process.argv[1], acc = process.argv[2];
console.log(JSON.stringify({
  accountId: acc,
  filename: "extrato-agosto.csv",
  content: csv,
  mapping: { date:"Data", description:"Descricao", debit:"Debito", credit:"Credito", dateFormat:"DMY", decimalSeparator:"," }
}));' "$CSV" "$ACC_ID")

echo "1. Pré-visualização (nada é gravado ainda)"
IMPORT=$(api POST /finance/imports "$BODY")
BATCH_ID=$(echo "$IMPORT" | jqv "o.batchId")

check "5 linhas lidas" "5" "$(echo "$IMPORT" | jqv "o.summary.total")"
check "1 linha com erro de data" "1" "$(echo "$IMPORT" | jqv "o.summary.withErrors")"
check "4 importáveis" "4" "$(echo "$IMPORT" | jqv "o.summary.importable")"
check "débito lido como negativo" "-45.200000" "$(echo "$IMPORT" | jqv "(o.records.find(r=>r.lineNumber===2)||{}).amount")"
check "crédito lido como positivo" "250.000000" "$(echo "$IMPORT" | jqv "(o.records.find(r=>r.lineNumber===4)||{}).amount")"
check "data DMY interpretada" "2026-08-15" "$(echo "$IMPORT" | jqv "(o.records.find(r=>r.lineNumber===2)||{}).date")"
check "descrição com vírgula preservada" "COMPRA CONTINENTE, LISBOA" "$(echo "$IMPORT" | jqv "(o.records.find(r=>r.lineNumber===2)||{}).description")"

# Nada foi criado ainda.
check "nenhuma transação criada antes de confirmar" "0" "$(api GET '/finance/transactions?limit=100' | jqv "o.items.length")"
check "saldo intacto antes de confirmar" "1000.000000" "$(api GET /finance/accounts | jqv "(o.find(a=>a.id===\"$ACC_ID\")||{}).balance")"

echo
echo "2. Confirmação"
SELECTIONS=$(node -e '
const recs = JSON.parse(process.argv[1]).records, cat = process.argv[2], income = process.argv[3];
const ok = recs.filter(r => r.errors.length === 0 && r.verdict === "NEW");
console.log(JSON.stringify({ selections: ok.map(r => ({ recordId: r.id, categoryId: r.amount.startsWith("-") ? cat : income })) }));' "$IMPORT" "$CAT" "$INCOME_CAT")

CONFIRM=$(api POST "/finance/imports/$BATCH_ID/confirm" "$SELECTIONS")
check "4 transações importadas" "4" "$(echo "$CONFIRM" | jqv "o.imported")"
check "transações visíveis" "4" "$(api GET '/finance/transactions?limit=100' | jqv "o.items.length")"

# 1000 - 45.20 - 13.99 + 250 - 60 = 1130.81
check "saldo após importação" "1130.810000" "$(api GET /finance/accounts | jqv "(o.find(a=>a.id===\"$ACC_ID\")||{}).balance")"

echo
echo "3. Reimportar o MESMO ficheiro"
IMPORT2=$(api POST /finance/imports "$BODY")
BATCH2_ID=$(echo "$IMPORT2" | jqv "o.batchId")
check "todas as 4 linhas marcadas como duplicado exato" "4" "$(echo "$IMPORT2" | jqv "o.summary.exactDuplicates")"
check "nenhuma importável" "0" "$(echo "$IMPORT2" | jqv "o.summary.importable")"
check "motivo do duplicado explicado" "sim" "$(echo "$IMPORT2" | jqv "(o.records.find(r=>r.lineNumber===2)||{}).duplicateReason ? 'sim':'nao'")"

# Confirmar sem selecionar nada não cria nada.
CONFIRM2=$(api POST "/finance/imports/$BATCH2_ID/confirm" '{"selections":[]}')
check "confirmação vazia não cria transações" "0" "$(echo "$CONFIRM2" | jqv "o.imported")"
check "continua com 4 transações" "4" "$(api GET '/finance/transactions?limit=100' | jqv "o.items.length")"
check "saldo inalterado" "1130.810000" "$(api GET /finance/accounts | jqv "o[0].balance")"

echo
echo "4. Duplicado dentro do próprio ficheiro"
CSV_DUP='Data;Descricao;Debito;Credito
20/08/2026;CAFE;2,50;
20/08/2026;CAFE;2,50;'
BODY_DUP=$(node -e '
const csv=process.argv[1], acc=process.argv[2];
console.log(JSON.stringify({accountId:acc,filename:"dup.csv",content:csv,
  mapping:{date:"Data",description:"Descricao",debit:"Debito",credit:"Credito",dateFormat:"DMY",decimalSeparator:","}}));' "$CSV_DUP" "$ACC_ID")

IMPORT3=$(api POST /finance/imports "$BODY_DUP")
check "linhas iguais dentro do ficheiro são dois movimentos (regra de contagem)" "0" "$(echo "$IMPORT3" | jqv "o.summary.exactDuplicates")"
check "as duas linhas continuam importáveis" "2" "$(echo "$IMPORT3" | jqv "o.summary.importable")"

echo
echo "5. Isolamento"
JAR2=$(mktemp)
curl -s -c "$JAR2" -X POST "$API/auth/register" -H 'Content-Type: application/json' \
  -d "{\"email\":\"outro-$(date +%s)@exemplo.local\",\"password\":\"palavra-passe-de-teste-456\",\"displayName\":\"Outro\"}" >/dev/null
STATUS=$(curl -s -b "$JAR2" -o /dev/null -w '%{http_code}' "$API/finance/imports/$BATCH_ID/preview")
check "outro household não vê a importação" "404" "$STATUS"
rm -f "$JAR2"

echo
echo "=============================================="
if [[ $fail -eq 0 ]]; then
  printf '%s%d verificações passaram, 0 falhas%s\n' "$GRN" "$pass" "$NC"; echo "=============================================="; exit 0
else
  printf '%s%d passaram, %d FALHARAM%s\n' "$RED" "$pass" "$fail" "$NC"; echo "=============================================="; exit 1
fi
