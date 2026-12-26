#!/usr/bin/env bash
#
# smoke-test-e2e-multicurrency.sh — percurso completo com EUR e BRL:
# criar conta → importar (Millennium, Banco do Brasil, Bradesco) → pré-visualizar
# → confirmar → transações → relatório por moeda → taxa manual → isolamento.
# Todos os dados são inventados.

set -euo pipefail

API="${1:-http://127.0.0.1:3333}/api/v1"
JAR="$(mktemp -t homeerp-e2e.XXXXXX)"; JAR2="$(mktemp -t homeerp-e2e2.XXXXXX)"
trap 'rm -f "$JAR" "$JAR2"' EXIT

GRN=$'\033[0;32m'; RED=$'\033[0;31m'; NC=$'\033[0m'
pass=0; fail=0
check() {
  if [[ "$2" == "$3" ]]; then printf '%s  ok  %s%s (%s)\n' "$GRN" "$NC" "$1" "$3"; pass=$((pass+1))
  else printf '%s FAIL %s%s\n      esperado: %s\n      obtido:   %s\n' "$RED" "$NC" "$1" "$2" "$3"; fail=$((fail+1)); fi
}
source "$(dirname "${BASH_SOURCE[0]}")/lib/money-key.sh"
api()  { local j="$JAR"; if [[ -n "${3:-}" ]]; then curl -s -b "$j" -c "$j" -X "$1" "$API$2" -H 'Content-Type: application/json' -d "$(keyed "$2" "$3")"; else curl -s -b "$j" -c "$j" -X "$1" "$API$2"; fi; }
api2() { if [[ -n "${3:-}" ]]; then curl -s -b "$JAR2" -c "$JAR2" -X "$1" "$API$2" -H 'Content-Type: application/json' -d "$(keyed "$2" "$3")"; else curl -s -b "$JAR2" -c "$JAR2" -X "$1" "$API$2"; fi; }
code() { curl -s -o /dev/null -w '%{http_code}' -b "$JAR" -X "$1" "$API$2" -H 'Content-Type: application/json' -d "$(keyed "$2" "$3")"; }
jqv() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const o=JSON.parse(s);const v=$1;console.log(v===undefined||v===null?'':v)}catch(e){console.log('ERRO_JSON')}})"; }
num() { node -e "console.log(Number(process.argv[1]).toFixed(4))" "$1"; }

# SMOKE_EMAIL fixa o utilizador principal (útil para inspecionar os dados no browser).
# Só se aceita um endereço de teste: o script grava dados na base de teste (L12-23).
if [[ -n "${SMOKE_EMAIL:-}" && "$SMOKE_EMAIL" != *@exemplo.local ]]; then
  echo "SMOKE_EMAIL tem de terminar em @exemplo.local (dados de teste, nunca um endereço real)." >&2; exit 1
fi
register() { local email="$2-$(date +%s)-$RANDOM@exemplo.local"; [[ "$2" == "e2e" && -n "${SMOKE_EMAIL:-}" ]] && email="$SMOKE_EMAIL"
  curl -s -c "$1" -X POST "$API/auth/register" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$email\",\"password\":\"palavra-passe-de-teste-123\",\"displayName\":\"$2\"}" >/dev/null; }
register "$JAR" e2e; register "$JAR2" outro

mkacc() { api POST /finance/accounts "{\"name\":\"$1\",\"kind\":\"ASSET\",\"type\":\"CHECKING\",\"currency\":\"$2\",\"openingBalance\":\"$3\",\"openingBalanceDate\":\"2026-09-30\"}" | jqv "o.id"; }
EUR_ACC=$(mkacc "Millennium" EUR 1000.00)
EUR2_ACC=$(mkacc "Poupança EUR" EUR 0)
BB_ACC=$(mkacc "BB Corrente" BRL 1000.00)
BR_ACC=$(mkacc "Bradesco Corrente" BRL 1045.90)

CATS=$(api GET /finance/categories/flat)
EXP=$(echo "$CATS" | jqv "(o.find(c=>c.type==='EXPENSE'&&c.path)||o.find(c=>c.type==='EXPENSE')).id")
INC=$(echo "$CATS" | jqv "o.find(c=>c.type==='INCOME').id")

body() { node -e 'console.log(JSON.stringify({accountId:process.argv[1],filename:"extrato.csv",content:process.argv[2],mapping:JSON.parse(process.argv[3])}))' "$1" "$2" "$3"; }
select_all() { node -e 'const r=JSON.parse(process.argv[1]).records;console.log(JSON.stringify({selections:r.filter(x=>x.errors.length===0&&x.verdict==="NEW").map(x=>({recordId:x.id,categoryId:Number(x.amount)<0?process.argv[2]:process.argv[3]}))}))' "$1" "$EXP" "$INC"; }

GENERIC='{"date":"x","description":"y","amount":"z"}'
MIL_MAP='{"date":"Data lançamento","description":"Descrição","amount":"Montante","dateFormat":"DMY","decimalSeparator":"."}'

MIL=$'Extrato de movimentos\r\nConta:;000-000000-00\r\nMoeda:;EUR\r\nData de:;01-10-2026\r\nData até:;31-10-2026\r\n\r\nData lançamento;Data valor;Descrição;Montante;Tipo;Saldo\r\n02-10-2026;02-10-2026;COMPRA LOJA EXEMPLO;-3.29;Débito;996.71\r\n05-10-2026;05-10-2026;ORDENADO FICTICIO;1500.00;Crédito;2496.71\r\n'
BB='Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento
01/10/2026,Saldo Anterior,,0,"1.000,00",
02/10/2026,Pix - Enviado,LOJA EXEMPLO,111,"-1.234,56",Saída
02/10/2026,Pix - Enviado,LOJA EXEMPLO,112,"-1.234,56",Saída
03/10/2026,Depósito,SALARIO FICTICIO,0,"2.500,00",Entrada
03/10/2026,Saldo do dia,,0,"1.030,88",
03/10/2026,S A L D O,,0,"1.030,88",'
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

echo "1. Millennium BCP (EUR)"
P=$(api POST /finance/imports "$(body "$EUR_ACC" "$MIL" "$MIL_MAP")")
check "2 movimentos" "2" "$(echo "$P" | jqv "o.summary.total")"
check "saldo confere (sem avisos)" "0" "$(echo "$P" | jqv "o.warnings.length")"
check "nada gravado antes de confirmar" "0" "$(api GET '/finance/transactions?limit=100' | jqv "o.items.length")"
check "confirmados" "2" "$(api POST "/finance/imports/$(echo "$P" | jqv "o.batchId")/confirm" "$(select_all "$P")" | jqv "o.imported")"
P2=$(api POST /finance/imports "$(body "$EUR_ACC" "$MIL" "$MIL_MAP")")
check "reimportação: tudo duplicado" "2" "$(echo "$P2" | jqv "o.summary.exactDuplicates")"

echo "2. Banco do Brasil e Bradesco (BRL)"
P=$(api POST /finance/imports "$(body "$BB_ACC" "$BB" "$GENERIC")")
check "BB reconhecido" "BANCO_DO_BRASIL" "$(echo "$P" | jqv "o.detectedBank.code")"
check "Pix repetido (documentos diferentes) não é duplicado" "3" "$(echo "$P" | jqv "o.summary.importable")"
check "BB confirmados" "3" "$(api POST "/finance/imports/$(echo "$P" | jqv "o.batchId")/confirm" "$(select_all "$P")" | jqv "o.imported")"
P=$(api POST /finance/imports "$(body "$BR_ACC" "$BR" "$GENERIC")")
check "Bradesco reconhecido" "BRADESCO" "$(echo "$P" | jqv "o.detectedBank.code")"
check "Bradesco confirmados" "2" "$(api POST "/finance/imports/$(echo "$P" | jqv "o.batchId")/confirm" "$(select_all "$P")" | jqv "o.imported")"
ACCS=$(api GET /finance/accounts)
bal() { echo "$ACCS" | jqv "(o.find(a=>a.id==='$1')||{}).balance"; }
check "saldo Millennium" "2496.7100" "$(num "$(bal "$EUR_ACC")")"
check "saldo BB" "1030.8800" "$(num "$(bal "$BB_ACC")")"
check "saldo Bradesco" "4000.0000" "$(num "$(bal "$BR_ACC")")"
check "7 transações" "7" "$(api GET '/finance/transactions?limit=100' | jqv "o.items.length")"

echo "3. Transferências entre contas próprias (não são despesa nem receita)"
TR1=$(code POST /finance/transactions/transfer "{\"fromAccountId\":\"$EUR_ACC\",\"toAccountId\":\"$EUR2_ACC\",\"amount\":\"200.00\",\"currency\":\"EUR\",\"date\":\"2026-10-10\",\"description\":\"Reserva\"}")
check "transferência EUR→EUR" "201" "$TR1"
TR2=$(code POST /finance/transactions/transfer "{\"fromAccountId\":\"$BB_ACC\",\"toAccountId\":\"$EUR_ACC\",\"amount\":\"600.00\",\"currency\":\"BRL\",\"receivedAmount\":\"100.00\",\"receivedCurrency\":\"EUR\",\"exchangeRate\":\"0.166667\",\"date\":\"2026-10-11\",\"description\":\"Câmbio BR-PT\"}")
check "transferência BRL→EUR (taxa efetiva da operação)" "201" "$TR2"

ACCS=$(api GET /finance/accounts)
check "saldo Millennium após transferências (2496.71 − 200 + 100)" "2396.7100" "$(num "$(bal "$EUR_ACC")")"
check "saldo BB após câmbio (1030.88 − 600)" "430.8800" "$(num "$(bal "$BB_ACC")")"
check "saldo Poupança EUR" "200.0000" "$(num "$(bal "$EUR2_ACC")")"
TXS=$(api GET '/finance/transactions?limit=100')
check "transferência BRL→EUR lista 2 contas (sem repetições)" "2" "$(echo "$TXS" | jqv "o.items.find(t=>t.description==='Câmbio BR-PT').accounts.length")"
check "dashboard: maiores categorias com moeda própria" "BRL,EUR" "$(api GET '/finance/dashboard/summary?month=2026-10-15' | jqv "o.topCategories.map(c=>c.currency).sort().join(',')")"

echo "4. Relatório de outubro por moeda (sem taxa de câmbio)"
R=$(api GET '/finance/reports/monthly?month=2026-10-15')
cur() { echo "$R" | jqv "(o.byCurrency.find(c=>c.currency==='$1')||{}).$2"; }
check "EUR receitas" "1500.0000" "$(num "$(cur EUR income)")"
check "EUR despesas" "3.2900" "$(num "$(cur EUR expenses)")"
check "BRL receitas" "5500.0000" "$(num "$(cur BRL income)")"
check "BRL despesas" "2515.0200" "$(num "$(cur BRL expenses)")"
check "totais com as duas moedas (EUR e BRL)" "2" "$(echo "$R" | jqv "o.byCurrency.length")"
check "total base só EUR (BRL por converter)" "3.2900" "$(num "$(echo "$R" | jqv "o.expenses")")"
check "5 movimentos BRL por converter" "5" "$(echo "$R" | jqv "o.unconvertedCount")"
check "valores não convertidos em BRL" "2515.0200" "$(num "$(echo "$R" | jqv "o.unconverted[0].expenses")")"
BAL=$(api GET '/finance/reports/balances?month=2026-10-15')
check "saldos separados por moeda (2 moedas)" "2" "$(echo "$BAL" | jqv "o.byCurrency.length")"

echo "5. Taxa manual de relatório"
check "taxa sem fonte é rejeitada" "400" "$(code POST /finance/exchange-rates '{"fromCurrency":"BRL","toCurrency":"EUR","rate":"0.16","referenceDate":"2026-10-01"}')"
check "moedas iguais rejeitadas" "400" "$(code POST /finance/exchange-rates '{"fromCurrency":"EUR","toCurrency":"EUR","rate":"1","referenceDate":"2026-10-01","source":"teste sintético"}')"
check "taxa zero rejeitada" "400" "$(code POST /finance/exchange-rates '{"fromCurrency":"BRL","toCurrency":"EUR","rate":"0","referenceDate":"2026-10-01","source":"teste sintético"}')"
check "taxa válida registada" "201" "$(code POST /finance/exchange-rates '{"fromCurrency":"BRL","toCurrency":"EUR","rate":"0.16","referenceDate":"2026-10-01","source":"valor sintético de teste"}')"
R=$(api GET '/finance/reports/monthly?month=2026-10-15')
check "despesas convertidas = 3.29 + 2515.02 × 0.16" "405.6932" "$(num "$(echo "$R" | jqv "o.expenses")")"
check "nada por converter" "0" "$(echo "$R" | jqv "o.unconvertedCount")"
check "taxa usada indicada com fonte" "valor sintético de teste" "$(echo "$R" | jqv "o.ratesUsed[0].source")"
check "totais por moeda inalterados" "2515.0200" "$(num "$(cur BRL expenses)")"
R=$(api GET '/finance/reports/monthly?month=2026-12-15')
check "mês sem taxa válida (>31 dias) não converte" "0" "$(echo "$R" | jqv "o.ratesUsed.length")"

echo "5b. Relatório anual por moeda"
Y=$(api GET '/finance/reports/annual?year=2026')
ycur() { echo "$Y" | jqv "(o.byCurrency.find(c=>c.currency==='$1')||{}).$2"; }
check "anual EUR receitas" "1500.0000" "$(num "$(ycur EUR income)")"
check "anual BRL despesas" "2515.0200" "$(num "$(ycur BRL expenses)")"
check "anual BRL outubro" "2515.0200" "$(num "$(echo "$Y" | jqv "o.byCurrency.find(c=>c.currency==='BRL').months[9].expenses")")"
check "anual convertido com a taxa manual" "405.6932" "$(num "$(echo "$Y" | jqv "o.expenses")")"
check "anual: taxa usada indicada" "1" "$(echo "$Y" | jqv "o.ratesUsed.length")"
check "membros: nome sem email" "1" "$(api GET /auth/members | jqv "o.length===1&&!('email' in o[0])?1:0")"

echo "6. Filtro por pessoa"
R=$(api GET "/finance/reports/monthly?month=2026-10-15&holderPersonId=$(node -p 'crypto.randomUUID()')")
check "titular sem contas: totais a zero" "0" "$(echo "$R" | jqv "o.byCurrency.length")"

echo "7. Isolamento entre households"
check "outro household não vê taxas" "0" "$(api2 GET /finance/exchange-rates | jqv "o.items.length")"
check "outro household não vê movimentos no relatório" "0" "$(api2 GET '/finance/reports/monthly?month=2026-10-15' | jqv "o.byCurrency.length")"
check "outro household não importa para a minha conta" "404" "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR2" -X POST "$API/finance/imports" -H 'Content-Type: application/json' -d "$(body "$BB_ACC" "$BB" "$GENERIC")")"

echo
if [[ $fail -eq 0 ]]; then printf '%s%d verificações passaram, 0 falhas%s\n' "$GRN" "$pass" "$NC"; exit 0
else printf '%s%d passaram, %d FALHARAM%s\n' "$RED" "$pass" "$fail" "$NC"; exit 1; fi
