#!/usr/bin/env bash
#
# smoke-test.sh — exercita o fluxo financeiro completo contra a API real.
#
# Não testa que as páginas carregam. Testa que o produto funciona:
# criar conta → receita → despesa → transferência → cartão → parcelamento
# → fatura → pagamento → dashboard, verificando os saldos em cada passo.
#
# Uso: scripts/smoke-test.sh [http://127.0.0.1:3333]

set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/target-guard.sh"
source "$(dirname "${BASH_SOURCE[0]}")/lib/money-key.sh"
TARGET="${1:-http://127.0.0.1:3333}"
assert_local_target "$TARGET"
API="$TARGET/api/v1"
JAR="$(mktemp -t homeerp-cookies.XXXXXX)"
trap 'rm -f "$JAR"' EXIT

GRN=$'\033[0;32m'; RED=$'\033[0;31m'; YEL=$'\033[0;33m'; NC=$'\033[0m'
pass=0; fail=0

check() {
  local label="$1" expected="$2" actual="$3"
  if [[ "$expected" == "$actual" ]]; then
    printf '%s  ok  %s%s (%s)\n' "$GRN" "$NC" "$label" "$actual"
    pass=$((pass + 1))
  else
    printf '%s FAIL %s%s\n      esperado: %s\n      obtido:   %s\n' \
      "$RED" "$NC" "$label" "$expected" "$actual"
    fail=$((fail + 1))
  fi
}

api() {
  local method="$1" path="$2" body="${3:-}"
  if [[ -n "$body" ]]; then
    curl -s -b "$JAR" -c "$JAR" -X "$method" "$API$path" \
      -H 'Content-Type: application/json' -d "$(keyed "$path" "$body")"
  else
    curl -s -b "$JAR" -c "$JAR" -X "$method" "$API$path"
  fi
}

jqv() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const o=JSON.parse(s);const v=$1;console.log(v===undefined?'':v)}catch(e){console.log('')}})"; }

echo "=============================================="
echo " Home ERP — smoke test do fluxo financeiro"
echo "=============================================="
echo

# --- 0. Registo -------------------------------------------------------------
EMAIL="smoke-$(date +%s)@exemplo.local"
echo "1. Registo e sessão"
ME=$(curl -s -b "$JAR" -c "$JAR" -X POST "$API/auth/register" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"palavra-passe-de-teste-123\",\"displayName\":\"Teste\",\"householdName\":\"Casa Teste\",\"baseCurrency\":\"EUR\"}")
HOUSEHOLD=$(echo "$ME" | jqv "o.household&&o.household.name")
check "household criado" "Casa Teste" "$HOUSEHOLD"

CATS=$(api GET /finance/categories/flat)
CAT_SUPER=$(echo "$CATS" | jqv "(o.find(c=>c.name==='Supermercado')||{}).id")
CAT_SALARIO=$(echo "$CATS" | jqv "(o.find(c=>c.name==='Salário')||{}).id")
CAT_ELETRO=$(echo "$CATS" | jqv "(o.find(c=>c.name==='Eletrónica')||{}).id")
CAT_TAXAS=$(echo "$CATS" | jqv "(o.find(c=>c.name==='Taxas bancárias')||{}).id")
# Sem as quatro categorias a verificação falha em vez de desaparecer (L13-14).
check "categorias por omissão criadas" "ok" "$([[ -n "$CAT_SUPER" && -n "$CAT_SALARIO" && -n "$CAT_ELETRO" && -n "$CAT_TAXAS" ]] && echo ok || echo em-falta)"

# --- 1. Contas --------------------------------------------------------------
echo
echo "2. Contas"
ACC1=$(api POST /finance/accounts '{"name":"Conta Corrente","kind":"ASSET","type":"CHECKING","currency":"EUR","country":"PT","openingBalance":"5000.00"}')
ACC1_ID=$(echo "$ACC1" | jqv "o.id")
ACC2=$(api POST /finance/accounts '{"name":"Poupança","kind":"ASSET","type":"SAVINGS","currency":"EUR","country":"PT","openingBalance":"10000.00"}')
ACC2_ID=$(echo "$ACC2" | jqv "o.id")
ACC3=$(api POST /finance/accounts '{"name":"Conta Brasil","kind":"ASSET","type":"CHECKING","currency":"BRL","country":"BR","openingBalance":"20000.00"}')
ACC3_ID=$(echo "$ACC3" | jqv "o.id")

BAL=$(api GET /finance/accounts | jqv "(o.find(a=>a.name==='Conta Corrente')||{}).balance")
check "saldo inicial da conta corrente" "5000.000000" "$BAL"

TOTALS=$(api GET /finance/accounts/totals)
check "totais separados por moeda (EUR)" "15000.000000" "$(echo "$TOTALS" | jqv "o.EUR")"
check "totais separados por moeda (BRL)" "20000.000000" "$(echo "$TOTALS" | jqv "o.BRL")"

# --- 2. Receita e despesa ---------------------------------------------------
echo
echo "3. Receita e despesa"
api POST /finance/transactions/income "{\"accountId\":\"$ACC1_ID\",\"categoryId\":\"$CAT_SALARIO\",\"amount\":\"3200.00\",\"currency\":\"EUR\",\"date\":\"2026-08-01\",\"description\":\"Salário de agosto\"}" >/dev/null
api POST /finance/transactions/expense "{\"accountId\":\"$ACC1_ID\",\"categoryId\":\"$CAT_SUPER\",\"amount\":\"127.45\",\"currency\":\"EUR\",\"date\":\"2026-08-03\",\"description\":\"Compras da semana\",\"merchantName\":\"Continente\"}" >/dev/null

BAL=$(api GET /finance/accounts | jqv "(o.find(a=>a.name==='Conta Corrente')||{}).balance")
check "saldo após +3200 e -127,45" "8072.550000" "$BAL"

# --- 3. Transferência -------------------------------------------------------
echo
echo "4. Transferência entre contas próprias"
api POST /finance/transactions/transfer "{\"fromAccountId\":\"$ACC1_ID\",\"toAccountId\":\"$ACC2_ID\",\"amount\":\"500.00\",\"currency\":\"EUR\",\"date\":\"2026-08-05\",\"description\":\"Reforço da poupança\"}" >/dev/null

BAL1=$(api GET /finance/accounts | jqv "(o.find(a=>a.name==='Conta Corrente')||{}).balance")
BAL2=$(api GET /finance/accounts | jqv "(o.find(a=>a.name==='Poupança')||{}).balance")
check "origem debitada" "7572.550000" "$BAL1"
check "destino creditado" "10500.000000" "$BAL2"

DASH=$(api GET '/finance/dashboard/summary?month=2026-08-15')
check "transferência NÃO conta como despesa" "127.450000" "$(echo "$DASH" | jqv "o.month.expense")"
check "transferência NÃO conta como receita" "3200.000000" "$(echo "$DASH" | jqv "o.month.income")"

# --- 4. Cartão de crédito ---------------------------------------------------
echo
echo "5. Cartão de crédito e alocação por ciclo"
CARD=$(api POST /finance/cards "{\"name\":\"Cartão Principal\",\"currency\":\"EUR\",\"closingDay\":25,\"dueDay\":8,\"creditLimit\":\"3000.00\",\"paymentAccountId\":\"$ACC1_ID\"}")
CARD_ID=$(echo "$CARD" | jqv "o.id")

# Compra antes do fecho → fatura que fecha a 25/08, vence a 08/09
api POST /finance/transactions/expense "{\"cardId\":\"$CARD_ID\",\"categoryId\":\"$CAT_SUPER\",\"amount\":\"85.40\",\"currency\":\"EUR\",\"date\":\"2026-08-10\",\"description\":\"Compra no cartão\"}" >/dev/null
# Compra depois do fecho → fatura seguinte
api POST /finance/transactions/expense "{\"cardId\":\"$CARD_ID\",\"categoryId\":\"$CAT_SUPER\",\"amount\":\"40.00\",\"currency\":\"EUR\",\"date\":\"2026-08-26\",\"description\":\"Compra pós-fecho\"}" >/dev/null

STMTS=$(api GET "/finance/cards/$CARD_ID/statements")
check "fatura de agosto fecha a 25" "2026-08-25" "$(echo "$STMTS" | jqv "(o.find(s=>s.closingDate==='2026-08-25')||{}).closingDate")"
check "fatura de agosto vence a 08/09" "2026-09-08" "$(echo "$STMTS" | jqv "(o.find(s=>s.closingDate==='2026-08-25')||{}).dueDate")"
check "compra de 10/08 na fatura de agosto" "85.400000" "$(echo "$STMTS" | jqv "(o.find(s=>s.closingDate==='2026-08-25')||{}).totalAmount")"
check "compra de 26/08 na fatura seguinte" "40.000000" "$(echo "$STMTS" | jqv "(o.find(s=>s.closingDate==='2026-09-25')||{}).totalAmount")"

DEBT=$(api GET /finance/cards | jqv "(o.find(c=>c.name==='Cartão Principal')||{}).currentDebt")
check "dívida total do cartão" "125.400000" "$DEBT"
check "limite disponível" "2874.600000" "$(api GET /finance/cards | jqv "(o.find(c=>c.name==='Cartão Principal')||{}).availableLimit")"

# --- 5. Parcelamento --------------------------------------------------------
echo
echo "6. Compra parcelada"
PLAN=$(api POST /finance/transactions/installment-purchase "{\"cardId\":\"$CARD_ID\",\"categoryId\":\"$CAT_ELETRO\",\"totalAmount\":\"6000.00\",\"installmentCount\":10,\"currency\":\"EUR\",\"purchaseDate\":\"2026-08-12\",\"description\":\"Portátil\",\"merchantName\":\"Worten\"}")
check "10 parcelas criadas" "10" "$(echo "$PLAN" | jqv "o.installments")"

# 1000,00 em 3 → a última fica com o cêntimo residual
PLAN2=$(api POST /finance/transactions/installment-purchase "{\"cardId\":\"$CARD_ID\",\"categoryId\":\"$CAT_ELETRO\",\"totalAmount\":\"1000.00\",\"installmentCount\":3,\"currency\":\"EUR\",\"purchaseDate\":\"2026-08-12\",\"description\":\"Telemóvel\"}")
check "3 parcelas criadas" "3" "$(echo "$PLAN2" | jqv "o.installments")"

TX=$(api GET '/finance/transactions?limit=200')
P1=$(echo "$TX" | jqv "(o.items.find(t=>t.description==='Telemóvel (1/3)')||{}).amount")
P3=$(echo "$TX" | jqv "(o.items.find(t=>t.description==='Telemóvel (3/3)')||{}).amount")
check "parcela 1/3 de 1000,00" "333.330000" "$P1"
check "parcela 3/3 leva o cêntimo residual" "333.340000" "$P3"

# --- 6. Pagamento de fatura -------------------------------------------------
echo
echo "7. Pagamento de fatura — sem dupla contagem"
DASH_BEFORE=$(api GET '/finance/dashboard/summary?month=2026-09-15')
EXP_BEFORE=$(echo "$DASH_BEFORE" | jqv "o.month.expense")

STMT_AUG=$(echo "$STMTS" | jqv "(o.find(s=>s.closingDate==='2026-08-25')||{}).id")
STMTS2=$(api GET "/finance/cards/$CARD_ID/statements")
STMT_AUG=$(echo "$STMTS2" | jqv "(o.find(s=>s.closingDate==='2026-08-25')||{}).id")
AUG_TOTAL=$(echo "$STMTS2" | jqv "(o.find(s=>s.closingDate==='2026-08-25')||{}).totalAmount")

api POST /finance/transactions/card-payment "{\"cardId\":\"$CARD_ID\",\"fromAccountId\":\"$ACC1_ID\",\"amount\":\"$AUG_TOTAL\",\"date\":\"2026-09-08\",\"statementId\":\"$STMT_AUG\"}" >/dev/null

DASH_AFTER=$(api GET '/finance/dashboard/summary?month=2026-09-15')
EXP_AFTER=$(echo "$DASH_AFTER" | jqv "o.month.expense")
check "pagamento da fatura NÃO cria segunda despesa" "$EXP_BEFORE" "$EXP_AFTER"

STMTS3=$(api GET "/finance/cards/$CARD_ID/statements")
check "fatura marcada como paga" "PAID" "$(echo "$STMTS3" | jqv "(o.find(s=>s.closingDate==='2026-08-25')||{}).status")"

# --- 7. Isolamento entre households ----------------------------------------
echo
echo "8. Isolamento entre households (teste negativo)"
JAR2="$(mktemp -t homeerp-cookies2.XXXXXX)"
EMAIL2="intruso-$(date +%s)@exemplo.local"
curl -s -c "$JAR2" -X POST "$API/auth/register" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL2\",\"password\":\"outra-palavra-passe-456\",\"displayName\":\"Intruso\"}" >/dev/null

OTHER_ACCOUNTS=$(curl -s -b "$JAR2" "$API/finance/accounts")
check "outro household não vê contas alheias" "0" "$(echo "$OTHER_ACCOUNTS" | jqv "o.length")"

STATUS=$(curl -s -b "$JAR2" -o /dev/null -w '%{http_code}' "$API/finance/accounts/$ACC1_ID")
check "acesso direto por id a conta alheia é recusado" "404" "$STATUS"

STATUS=$(curl -s -b "$JAR2" -o /dev/null -w '%{http_code}' -X POST "$API/finance/transactions/expense" \
  -H 'Content-Type: application/json' \
  -d "{\"idempotencyKey\":\"smoke-intruso-0001\",\"accountId\":\"$ACC1_ID\",\"categoryId\":\"$CAT_SUPER\",\"amount\":\"1.00\",\"currency\":\"EUR\",\"date\":\"2026-08-10\",\"description\":\"ataque\"}")
check "escrita em conta alheia é recusada" "404" "$STATUS"
rm -f "$JAR2"

# --- 8. Validações ----------------------------------------------------------
echo
echo "9. Validação de entrada"
STATUS=$(api POST /finance/transactions/expense "{\"accountId\":\"$ACC1_ID\",\"categoryId\":\"$CAT_SUPER\",\"amount\":\"12,50\",\"currency\":\"EUR\",\"date\":\"2026-08-10\",\"description\":\"virgula\"}" | jqv "o.status")
check "montante com vírgula é rejeitado" "400" "$STATUS"

STATUS=$(api POST /finance/transactions/expense "{\"accountId\":\"$ACC1_ID\",\"cardId\":\"$CARD_ID\",\"categoryId\":\"$CAT_SUPER\",\"amount\":\"10.00\",\"currency\":\"EUR\",\"date\":\"2026-08-10\",\"description\":\"ambos\"}" | jqv "o.status")
check "conta e cartão em simultâneo é rejeitado" "400" "$STATUS"

STATUS=$(api POST /finance/transactions/transfer "{\"fromAccountId\":\"$ACC1_ID\",\"toAccountId\":\"$ACC1_ID\",\"amount\":\"10.00\",\"currency\":\"EUR\",\"date\":\"2026-08-10\",\"description\":\"mesma conta\"}" | jqv "o.status")
check "transferência para a própria conta é rejeitada" "400" "$STATUS"

STATUS=$(api POST /finance/accounts '{"name":"X","kind":"ASSET","type":"CHECKING","currency":"EURO"}' | jqv "o.status")
check "moeda inválida é rejeitada" "400" "$STATUS"

# --- Resultado --------------------------------------------------------------
echo
echo "=============================================="
if [[ $fail -eq 0 ]]; then
  printf '%s%d verificações passaram, 0 falhas%s\n' "$GRN" "$pass" "$NC"
  echo "=============================================="
  exit 0
else
  printf '%s%d passaram, %d FALHARAM%s\n' "$RED" "$pass" "$fail" "$NC"
  echo "=============================================="
  exit 1
fi
