#!/usr/bin/env bash
# Verifica se o limite de login se contorna (a) com um X-Forwarded-For
# falsificado ou (b) com pedidos em simultâneo.
#
#   ./verify.sh http://<endereço do nginx do ERP>
#
# Faz 12 tentativas seguidas, cada uma com um IP inventado, e depois 30 em
# simultâneo, sempre contra emails que NÃO EXISTEM. O limite é por (IP, email):
# nenhuma conta real fica bloqueada.
# Executar a partir da mesma rede de onde viria um atacante (outro dispositivo
# da LAN). Saída: 0 protegido; 1 vulnerável; 2 resultado inconclusivo.
set -euo pipefail
BASE="${1:?Uso: verify.sh http://<endereço>}"
EMAIL="verificacao-$(date +%s)-$$@exemplo.invalid"
# Built outside "$( )": bash 3.2 (macOS) brace-expands JSON nested there.
BODY=$(printf '{"email":"%s","password":"%s"}' "$EMAIL" 'fake-wrong-password')
codes=()
for i in $(seq 1 12); do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 \
    -H 'Content-Type: application/json' -H "X-Forwarded-For: 10.9.8.$i" \
    --data-raw "$BODY" "${BASE%/}/api/v1/auth/login" || true)
  codes+=("$code")
done
echo "Respostas: ${codes[*]}"
blocked=0
for c in "${codes[@]}"; do
  case "$c" in
    401) ;;
    429) blocked=1 ;;
    *) echo "INCONCLUSIVO: resposta inesperada ($c). O endereço é o do nginx do ERP?"; exit 2 ;;
  esac
done
failed=0
if [[ $blocked != 1 ]]; then
  echo "VULNERÁVEL (cabeçalho falsificado): 12 tentativas sem bloqueio."
  failed=1
fi

# (b) Rajada, com outro email. Mais de 8 respostas 401 é mais do que o limite.
BODY=$(printf '{"email":"rajada-%s","password":"%s"}' "$EMAIL" 'fake-wrong-password')
results=$(mktemp)
trap 'rm -f "$results"' EXIT
for i in $(seq 1 30); do
  curl -s -o /dev/null -w '%{http_code}\n' --max-time 30 -H 'Content-Type: application/json' \
    --data-raw "$BODY" "${BASE%/}/api/v1/auth/login" >> "$results" &
done
wait
evaluated=$(grep -c '^401$' "$results" || true)
refused=$(grep -c '^429$' "$results" || true)
echo "Rajada de 30: avaliadas $evaluated, recusadas $refused"
if [[ $((evaluated + refused)) != 30 ]]; then
  echo "INCONCLUSIVO: respostas inesperadas na rajada."
  exit 2
fi
if [[ $evaluated -gt 8 ]]; then
  echo "VULNERÁVEL (pedidos simultâneos): $evaluated tentativas avaliadas, quando o limite é 8."
  failed=1
fi

if [[ $failed = 0 ]]; then
  echo "PROTEGIDO: o limite atuou com o cabeçalho falsificado e com pedidos simultâneos."
else
  exit 1
fi
