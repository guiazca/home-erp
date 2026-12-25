#!/usr/bin/env bash
#
# smoke-test-import-brazil.sh — extratos sintéticos do Banco do Brasil e do
# Bradesco: pré-visualizar → confirmar → movimentos → relatório mensal.
# Todos os dados são inventados.

set -euo pipefail

API="${1:-http://127.0.0.1:3333}/api/v1"
JAR="$(mktemp -t homeerp-br.XXXXXX)"
trap 'rm -f "$JAR"' EXIT

GRN=$'\033[0;32m'; RED=$'\033[0;31m'; NC=$'\033[0m'
pass=0; fail=0
check() {
  if [[ "$2" == "$3" ]]; then printf '%s  ok  %s%s (%s)\n' "$GRN" "$NC" "$1" "$3"; pass=$((pass+1))
  else printf '%s FAIL %s%s\n      esperado: %s\n      obtido:   %s\n' "$RED" "$NC" "$1" "$2" "$3"; fail=$((fail+1)); fi
}
api() {
  if [[ -n "${3:-}" ]]; then curl -s -b "$JAR" -c "$JAR" -X "$1" "$API$2" -H 'Content-Type: application/json' -d "$3"
  else curl -s -b "$JAR" -c "$JAR" -X "$1" "$API$2"; fi
}
jqv() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const o=JSON.parse(s);const v=$1;console.log(v===undefined||v===null?'':v)}catch(e){console.log('ERRO_JSON')}})"; }

curl -s -c "$JAR" -X POST "$API/auth/register" -H 'Content-Type: application/json' \
  -d "{\"email\":\"br-$(date +%s)@exemplo.local\",\"password\":\"palavra-passe-de-teste-123\",\"displayName\":\"BR\"}" >/dev/null

BB_ACC=$(api POST /finance/accounts '{"name":"BB Corrente","kind":"ASSET","type":"CHECKING","currency":"BRL","openingBalance":"1000.00"}' | jqv "o.id")
BR_ACC=$(api POST /finance/accounts '{"name":"Bradesco Corrente","kind":"ASSET","type":"CHECKING","currency":"BRL","openingBalance":"1045.90"}' | jqv "o.id")
CAT=$(api GET /finance/categories/flat | jqv "(o.find(c=>c.name==='Supermercado')||{}).id")
INCOME_CAT=$(api GET /finance/categories/flat | jqv "(o.find(c=>c.type==='INCOME'&&c.parentId)||{}).id")

body() { node -e 'console.log(JSON.stringify({accountId:process.argv[1],filename:"extrato.csv",content:process.argv[2],mapping:{date:"x",description:"y",amount:"z"}}))' "$1" "$2"; }

BB='Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento
01/10/2026,Saldo Anterior,,0,"1.000,00",
02/10/2026,Pix - Enviado,LOJA EXEMPLO,111,"-1.234,56",Saída
02/10/2026,Pix - Enviado,LOJA EXEMPLO,112,"-1.234,56",Saída
03/10/2026,Depósito,SALARIO FICTICIO,0,"2.500,00",Entrada
03/10/2026,Saldo do dia,,0,"1.030,88",
03/10/2026,S A L D O,,0,"1.030,88",'

echo "1. Banco do Brasil: pré-visualização"
P=$(api POST /finance/imports "$(body "$BB_ACC" "$BB")")
check "banco reconhecido" "BANCO_DO_BRASIL" "$(echo "$P" | jqv "o.detectedBank.code")"
check "3 movimentos (saldos ignorados)" "3" "$(echo "$P" | jqv "o.summary.total")"
check "sem avisos (saldo confere)" "0" "$(echo "$P" | jqv "o.warnings.length")"
check "Pix repetido com documentos diferentes não é duplicado" "3" "$(echo "$P" | jqv "o.summary.importable")"
check "nada gravado antes de confirmar" "0" "$(api GET '/finance/transactions?limit=100' | jqv "o.items.length")"
SEL=$(node -e 'const r=JSON.parse(process.argv[1]).records;console.log(JSON.stringify({selections:r.map(x=>({recordId:x.id,categoryId:String(x.amount).startsWith("-")?process.argv[2]:process.argv[3]}))}))' "$P" "$CAT" "$INCOME_CAT")
check "3 importados" "3" "$(api POST "/finance/imports/$(echo "$P" | jqv "o.batchId")/confirm" "$SEL" | jqv "o.imported")"
check "saldo BRL = saldo do extrato" "1030.880000" "$(api GET /finance/accounts | jqv "(o.find(a=>a.id==='$BB_ACC')||{}).balance")"

echo "2. Reimportar o mesmo extrato"
P2=$(api POST /finance/imports "$(body "$BB_ACC" "$BB")")
check "3 duplicados" "3" "$(echo "$P2" | jqv "o.summary.exactDuplicates")"
check "aviso do ficheiro repetido" "1" "$(echo "$P2" | jqv "o.warnings.filter(w=>w.code==='IMPORT_WARNING_PREVIOUS_LOAD').length")"

echo "3. Bradesco"
BR='Extrato de: Ag: 0000 | Conta: 0000000-0
;;;;;
Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)
02/10/2026;COMPRA EXEMPLO;123;;45,90;1.000,00
05/10/2026;SALARIO FICTICIO;456;3.000,00;;4.000,00
;;;;;
Total;;;3.000,00;45,90;
Os dados acima têm como base o processamento
Lançamentos periódicos
Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)
Não há lançamentos disponíveis'
P3=$(api POST /finance/imports "$(body "$BR_ACC" "$BR")")
check "banco reconhecido" "BRADESCO" "$(echo "$P3" | jqv "o.detectedBank.code")"
check "2 movimentos" "2" "$(echo "$P3" | jqv "o.summary.total")"
check "sem avisos" "0" "$(echo "$P3" | jqv "o.warnings.length")"
SEL3=$(node -e 'const r=JSON.parse(process.argv[1]).records;console.log(JSON.stringify({selections:r.map(x=>({recordId:x.id,categoryId:String(x.amount).startsWith("-")?process.argv[2]:process.argv[3]}))}))' "$P3" "$CAT" "$INCOME_CAT")
check "2 importados" "2" "$(api POST "/finance/imports/$(echo "$P3" | jqv "o.batchId")/confirm" "$SEL3" | jqv "o.imported")"

echo "4. Conta EUR recebe extrato BRL"
EUR_ACC=$(api POST /finance/accounts '{"name":"Conta EUR","kind":"ASSET","type":"CHECKING","currency":"EUR","openingBalance":"0"}' | jqv "o.id")
P4=$(api POST /finance/imports "$(body "$EUR_ACC" "$BB")")
check "extrato BRL numa conta EUR é recusado" "400" "$(echo "$P4" | jqv "o.status")"

echo "5. Relatório mensal de outubro"
check "o relatório responde 200" "200" "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR" "$API/finance/reports/monthly?month=2026-10-15")"
R=$(api GET '/finance/reports/monthly?month=2026-10-15')
BRL="(o.byCurrency.find(c=>c.currency==='BRL')||{})"
check "receitas BRL: 2.500,00 + 3.000,00" "5500.000000" "$(echo "$R" | jqv "$BRL.income")"
check "despesas BRL: 1.234,56 × 2 + 45,90" "2515.020000" "$(echo "$R" | jqv "$BRL.expenses")"
check "o extrato recusado não criou movimentos em EUR" "0" "$(echo "$R" | jqv "o.byCurrency.filter(c=>c.currency==='EUR'&&(Number(c.income)||Number(c.expenses))).length")"

echo
if [[ $fail -eq 0 ]]; then printf '%s%d verificações passaram, 0 falhas%s\n' "$GRN" "$pass" "$NC"; exit 0
else printf '%s%d passaram, %d FALHARAM%s\n' "$RED" "$pass" "$fail" "$NC"; exit 1; fi
