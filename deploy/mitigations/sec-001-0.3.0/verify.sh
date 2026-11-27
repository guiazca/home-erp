#!/usr/bin/env bash
# Checks the SEC-001 containment WITHOUT sending the attack: the probe is a
# complete, valid compressed body, which no release crashes on. Safe to run
# against an installation. Nothing is created and no account is touched.
#
#   ./verify.sh http://<address of the ERP nginx>
#
# It says nothing about the login limit (see the limits in
# docs/operations/24-contencao-sec-001.md).
# Exit: 0 contained; 1 compressed bodies reach the API; 2 inconclusive.
set -euo pipefail
BASE="${1:?Usage: verify.sh http://<address>}"
URL="${BASE%/}/api/v1/sec-001-probe"
body=$(mktemp)
trap 'rm -f "$body"' EXIT
printf '{}' | gzip -c > "$body"

probe() { curl -s -o /dev/null -w '%{http_code}' --max-time 15 -H 'Content-Type: application/json' "$@" "$URL" || true; }
plain=$(probe --data-raw '{}')
compressed=$(probe -H 'Content-Encoding: gzip' --data-binary @"$body")
echo "Pedido normal: $plain | pedido comprimido (valido): $compressed"

# The route does not exist: a normal request must reach the API and get 404.
if [[ "$plain" != 404 ]]; then
  echo "INCONCLUSIVO: o pedido normal devia chegar a API (404). O endereco e o do nginx do ERP?"
  exit 2
fi
case "$compressed" in
  415) echo "CONTIDO (SEC-001): o nginx recusa corpos comprimidos."; exit 0 ;;
  404) echo "EXPOSTO (SEC-001): corpos comprimidos chegam a API."; exit 1 ;;
  *) echo "INCONCLUSIVO: resposta inesperada ($compressed)."; exit 2 ;;
esac
