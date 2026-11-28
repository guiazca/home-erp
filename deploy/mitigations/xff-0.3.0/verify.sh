#!/usr/bin/env bash
# Verifica a mitigação do limite de login da 0.3.0: se o limite se contorna (a)
# com um X-Forwarded-For falsificado ou (b) com pedidos em simultâneo; (c) se o
# nginx em execução diz ter a versão atual da regra; e (d) se, com uma escrita a
# ser enviada, uma segunda é recusada (BKP-005). NÃO mede o que acontece quando o
# cliente desiste nem o tempo limite: (c) só lê a versão que o ficheiro carregado
# declara, e um ficheiro editado à mão pode declará-la sem ter a regra. A
# desistência prova-se, sobre os ficheiros, com scripts/test-login-mitigation.mjs;
# o tempo limite só é fixado pelo teste estático nginx-config.test.mjs. Correr DIRETAMENTE contra o
# nginx do ERP: um proxy à frente que guarde o pedido antes de o reenviar faz (d)
# falhar com a regra certa. Foi escrito para a mitigação: numa versão que limite
# o login só no código da aplicação, (c) e (d) falham sem haver contorno.
#
#   ./verify.sh http://<endereço do nginx do ERP>
#
# Faz 12 tentativas seguidas, cada uma com um IP inventado, e depois 30 em
# simultâneo, sempre contra emails que NÃO EXISTEM. O limite é por (IP, email):
# nenhuma conta real fica bloqueada. Em (d) usa rotas que não existem; nada é
# criado. Não usar o ERP a partir do mesmo endereço enquanto corre.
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

# (c) The running nginx says which rule it loaded. An older file, or a `web` that
# was not recreated after replacing it, does not.
rule=$(curl -s --max-time 15 "${BASE%/}/erp-write-rule" || true)
if [[ "$rule" != 'erp-write-rule 2' ]]; then
  echo "VULNERÁVEL (regra): o nginx em execução não tem a versão atual da mitigação (ficheiro anterior, web não recriado, ou sem mitigação)."
  failed=1
fi

# (d) While one write is still being sent, a second one, with another method and
# to another route, must be refused. Ordinary requests to routes that do not exist.
PROBE="${BASE%/}/api/v1/limit-probe"
first=$(mktemp)
trap 'rm -f "$results" "$first"' EXIT
( printf 'x'; sleep 8; printf 'y' ) | curl -s -o /dev/null -w '%{http_code}' --max-time 40 -X POST -H 'Content-Type: text/plain' -T - "$PROBE-first" > "$first" &
slow=$!
sleep 3
second=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X PUT -H 'Content-Type: text/plain' --data-raw 'x' "$PROBE-second" || true)
wait "$slow" || { echo "INCONCLUSIVO: o primeiro pedido da prova (d) não terminou."; exit 2; }
echo "Primeira escrita: $(cat "$first"); segunda, com a primeira em curso: $second"
[[ "$(cat "$first")" == 404 ]] || { echo "INCONCLUSIVO: a primeira escrita da prova (d) devia chegar à API (404)."; exit 2; }
case "$second" in
  429) ;;
  404) echo "VULNERÁVEL (duas escritas ao mesmo tempo): a segunda chegou à API. Confirmar que o endereço é o do próprio nginx do ERP, sem outro proxy à frente."; failed=1 ;;
  *) echo "INCONCLUSIVO: resposta inesperada ($second)."; exit 2 ;;
esac

if [[ $failed = 0 ]]; then
  echo "PROTEGIDO: o nginx em execução declara a versão atual da regra; o limite atuou com o cabeçalho falsificado e com pedidos simultâneos, e uma segunda escrita foi recusada com outra em curso. (Não mede a desistência do cliente nem o tempo limite.)"
else
  exit 1
fi
