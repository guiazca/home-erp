#!/usr/bin/env bash
# Verifica se um X-Forwarded-For falsificado contorna o limite de login.
#
#   ./verify.sh http://<endereço do nginx do ERP>
#
# Faz 12 tentativas falhadas contra um email que NÃO EXISTE, cada uma com um IP
# inventado. O limite é por (IP, email): nenhuma conta real fica bloqueada.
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
if [[ $blocked = 1 ]]; then
  echo "PROTEGIDO: o limite de tentativas atuou apesar do cabeçalho falsificado."
else
  echo "VULNERÁVEL: 12 tentativas sem bloqueio."
  exit 1
fi
