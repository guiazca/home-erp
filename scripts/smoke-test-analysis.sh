#!/usr/bin/env bash
#
# smoke-test-analysis.sh — verifica as funcionalidades que diferenciam o produto:
# decomposição da variação de uma fatura, deteção de divergências e Financial
# Inbox.
#
# Não basta detetar que uma conta subiu. Tem de dizer QUANTO veio de consumir
# mais e quanto veio de a tarifa ter aumentado — e admitir quando não sabe.

set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/target-guard.sh"
TARGET="${1:-http://127.0.0.1:3333}"
assert_local_target "$TARGET"
API="$TARGET/api/v1"
JAR="$(mktemp -t homeerp-analysis.XXXXXX)"
trap 'rm -f "$JAR"' EXIT

GRN=$'\033[0;32m'; RED=$'\033[0;31m'; YEL=$'\033[0;33m'; NC=$'\033[0m'
pass=0; fail=0

check() {
  local label="$1" expected="$2" actual="$3"
  if [[ "$expected" == "$actual" ]]; then
    printf '%s  ok  %s%s (%s)\n' "$GRN" "$NC" "$label" "$actual"
    pass=$((pass + 1))
  else
    printf '%s FAIL %s%s\n      esperado: %s\n      obtido:   %s\n' "$RED" "$NC" "$label" "$expected" "$actual"
    fail=$((fail + 1))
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
echo " Home ERP — análise, divergências e Inbox"
echo "=============================================="
echo

EMAIL="analise-$(date +%s)@exemplo.local"
curl -s -c "$JAR" -X POST "$API/auth/register" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"palavra-passe-de-teste-123\",\"displayName\":\"Análise\"}" >/dev/null

# --- 1. Fornecedor e faturas ------------------------------------------------
echo "1. Faturas de consumo com leituras"
PROVIDER=$(api POST /finance/providers '{"name":"EDP","serviceType":"electricity","country":"PT"}')
PROVIDER_ID=$(echo "$PROVIDER" | jqv "o.id")
check "fornecedor criado" "EDP" "$(echo "$PROVIDER" | jqv "o.name")"

# Fatura anterior: 95,80 · 271 kWh · 12,00 de taxas
BILL_PREV=$(api POST /finance/bills "{
  \"providerId\":\"$PROVIDER_ID\",
  \"periodStart\":\"2026-04-01\",\"periodEnd\":\"2026-04-30\",
  \"issueDate\":\"2026-05-02\",\"dueDate\":\"2026-05-15\",
  \"totalAmount\":\"95.80\",\"currency\":\"EUR\",
  \"previousReading\":\"12209\",\"currentReading\":\"12480\",\"consumptionUnit\":\"kWh\",
  \"lines\":[
    {\"description\":\"Energia\",\"lineType\":\"ENERGY\",\"quantity\":\"271\",\"unit\":\"kWh\",\"unitPrice\":\"0.309225\",\"amount\":\"83.80\"},
    {\"description\":\"Taxas\",\"lineType\":\"TAX\",\"amount\":\"12.00\"}
  ]}")
BILL_PREV_ID=$(echo "$BILL_PREV" | jqv "o.id")

# Fatura atual: 119,30 · 289 kWh · 13,00 de taxas
BILL_CUR=$(api POST /finance/bills "{
  \"providerId\":\"$PROVIDER_ID\",
  \"periodStart\":\"2026-05-01\",\"periodEnd\":\"2026-05-31\",
  \"issueDate\":\"2026-06-02\",\"dueDate\":\"2026-06-15\",
  \"totalAmount\":\"119.30\",\"currency\":\"EUR\",
  \"previousReading\":\"12480\",\"currentReading\":\"12769\",\"consumptionUnit\":\"kWh\",
  \"lines\":[
    {\"description\":\"Energia\",\"lineType\":\"ENERGY\",\"quantity\":\"289\",\"unit\":\"kWh\",\"unitPrice\":\"0.367820\",\"amount\":\"106.30\"},
    {\"description\":\"Taxas\",\"lineType\":\"TAX\",\"amount\":\"13.00\"}
  ]}")
BILL_CUR_ID=$(echo "$BILL_CUR" | jqv "o.id")

check "consumo derivado das leituras" "289" "$(api GET "/finance/bills/history/$PROVIDER_ID" | jqv "(o.find(b=>b.periodEnd==='2026-05-31')||{}).consumption")"

# --- 2. Decomposição da variação --------------------------------------------
echo
echo "2. Decomposição: quanto foi consumo, quanto foi tarifa"
VAR=$(api GET "/finance/bills/$BILL_CUR_ID/variance")

check "variação total" "23.500000" "$(echo "$VAR" | jqv "o.totalDelta")"
check "variação percentual" "24.53" "$(echo "$VAR" | jqv "o.totalDeltaPercent")"

CONS=$(echo "$VAR" | jqv "o.consumptionEffect")
PRICE=$(echo "$VAR" | jqv "o.priceEffect")
TAX=$(echo "$VAR" | jqv "o.taxEffect")
UNEXP=$(echo "$VAR" | jqv "o.unexplained")

echo "      consumo=$CONS  preço=$PRICE  impostos=$TAX  por explicar=$UNEXP"

check "efeito do consumo" "5.566052" "$CONS"
check "efeito do preço" "16.933948" "$PRICE"
check "efeito dos impostos" "1.000000" "$TAX"
check "nada fica por explicar" "0.000000" "$UNEXP"

# A soma das partes tem de ser exatamente o total. É a propriedade que torna a
# explicação confiável.
SUM=$(node -e "
const c=$CONS, p=$PRICE, t=$TAX;
console.log((c+p+t).toFixed(6));
")
check "consumo + preço + impostos = variação total" "23.500000" "$SUM"

# O preço pesou mais do que o consumo — a conclusão que interessa ao utilizador.
DRIVER=$(node -e "console.log(Math.abs($PRICE) > Math.abs($CONS) ? 'preço' : 'consumo')")
check "causa dominante identificada" "preço" "$DRIVER"

NARRATIVE=$(echo "$VAR" | jqv "o.narrative")
echo "      narrativa: $NARRATIVE"
check "narrativa menciona a tarifa" "sim" "$(node -e "console.log(process.argv[1].includes('tarifa')?'sim':'nao')" "$NARRATIVE")"

# --- 3. Degradação honesta sem leituras -------------------------------------
echo
echo "3. Sem leituras, o sistema admite que não sabe"
BILL_NO_READ=$(api POST /finance/bills "{
  \"providerId\":\"$PROVIDER_ID\",
  \"periodStart\":\"2026-06-01\",\"periodEnd\":\"2026-06-30\",
  \"issueDate\":\"2026-07-02\",\"dueDate\":\"2026-07-15\",
  \"totalAmount\":\"140.00\",\"currency\":\"EUR\"}")
BILL_NO_READ_ID=$(echo "$BILL_NO_READ" | jqv "o.id")

VAR2=$(api GET "/finance/bills/$BILL_NO_READ_ID/variance")
# O campo tem de existir e valer null: numa resposta de erro ele falta, e isso não é «não inventa».
check "a decomposição sem leituras responde 200" "200" "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR" "$API/finance/bills/$BILL_NO_READ_ID/variance")"
check "sem leituras não inventa efeito de consumo" "null" "$(echo "$VAR2" | jqv "JSON.stringify(o.consumptionEffect)")"
check "sem leituras não inventa efeito de preço" "null" "$(echo "$VAR2" | jqv "JSON.stringify(o.priceEffect)")"
check "declara as duas limitações" "2" "$(echo "$VAR2" | jqv "o.limitations.length")"
echo "      limitação: $(echo "$VAR2" | jqv "o.limitations[0]")"

# --- 4. Divergência e Financial Inbox ---------------------------------------
echo
echo "4. Divergência detetada e enviada para a Inbox"
ANALYSE=$(api POST "/finance/bills/$BILL_CUR_ID/analyse" '{}')
check "divergência registada" "1" "$(echo "$ANALYSE" | jqv "o.discrepancies")"

INBOX=$(api GET /finance/inbox)
check "item na Inbox" "1" "$(echo "$INBOX" | jqv "o.items.length")"
check "severidade alta" "HIGH" "$(echo "$INBOX" | jqv "o.items[0].severity")"
check "impacto financeiro quantificado" "23.500000" "$(echo "$INBOX" | jqv "o.items[0].financialImpact")"
check "tem evidência" "bill-variance-decomposition" "$(echo "$INBOX" | jqv "o.items[0].evidence.detectedByRule")"
check "regra versionada" "1" "$(echo "$INBOX" | jqv "o.items[0].evidence.ruleVersion")"
echo "      título: $(echo "$INBOX" | jqv "o.items[0].title")"

# --- 5. Variação abaixo do limiar não gera ruído ----------------------------
echo
echo "5. Variação pequena não gera alerta"
BILL_SMALL=$(api POST /finance/bills "{
  \"providerId\":\"$PROVIDER_ID\",
  \"periodStart\":\"2026-07-01\",\"periodEnd\":\"2026-07-31\",
  \"issueDate\":\"2026-08-02\",\"dueDate\":\"2026-08-15\",
  \"totalAmount\":\"144.00\",\"currency\":\"EUR\"}")
BILL_SMALL_ID=$(echo "$BILL_SMALL" | jqv "o.id")
ANALYSE2=$(api POST "/finance/bills/$BILL_SMALL_ID/analyse" '{}')
check "variação de 2,9% não gera alerta" "0" "$(echo "$ANALYSE2" | jqv "o.discrepancies")"

# --- 6. Recorrências e ausência ---------------------------------------------
echo
echo "6. Recorrência e deteção de ausência"
CATS=$(api GET /finance/categories/flat)
CAT_NET=$(echo "$CATS" | jqv "(o.find(c=>c.name==='Internet')||{}).id")

RULE=$(api POST /finance/recurring "{\"name\":\"Internet\",\"categoryId\":\"$CAT_NET\",\"expectedAmount\":\"39.99\",\"currency\":\"EUR\",\"frequency\":\"MONTHLY\",\"dayOfMonth\":6,\"startDate\":\"2026-01-06\",\"toleranceDays\":5,\"variancePercent\":\"10\"}")
RULE_ID=$(echo "$RULE" | jqv "o.id")
check "recorrência criada" "Internet" "$(echo "$RULE" | jqv "o.name")"

RECURRING=$(api GET /finance/recurring)
CHARGES=$(echo "$RECURRING" | jqv "(o.find(r=>r.name==='Internet')||{nextCharges:[]}).nextCharges.length")
check "cobranças esperadas geradas" "3" "$CHARGES"

# Gerar de novo tem de ser idempotente.
GEN=$(api POST "/finance/recurring/$RULE_ID/generate" '{}')
check "geração é idempotente" "0" "$(echo "$GEN" | jqv "o.created")"

# --- 7. Contagens da Inbox --------------------------------------------------
echo
echo "7. Contagens da Inbox"
COUNTS=$(api GET /finance/inbox/counts)
check "1 item em aberto" "1" "$(echo "$COUNTS" | jqv "o.open")"
check "1 de severidade alta" "1" "$(echo "$COUNTS" | jqv "o.high")"

ITEM_ID=$(echo "$INBOX" | jqv "o.items[0].id")
api PATCH "/finance/inbox/$ITEM_ID/resolve" '{"action":"RESOLVED","resolution":"Confirmado com o fornecedor."}' >/dev/null
check "após resolver, fila vazia" "0" "$(api GET /finance/inbox/counts | jqv "o.open")"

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
