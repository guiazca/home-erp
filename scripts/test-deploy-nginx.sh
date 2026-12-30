#!/usr/bin/env bash
# Prova os cabeçalhos e o comportamento do proxy com o nginx REAL da imagem de
# produção (deploy/Dockerfile.web), com deploy/nginx.conf e security-headers.conf
# montados tal como o Dockerfile os copia, em sistema de ficheiros só de leitura.
# Não toca em nenhum contentor existente: o nome é único e é removido no fim.
#   scripts/test-deploy-nginx.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE="${NGINX_IMAGE:-nginxinc/nginx-unprivileged:1.28-bookworm}"
NAME="home-erp-nginx-test-$$"
WORK="$(mktemp -d)"
fail=0

NET="home-erp-nginx-test-net-$$"
STUB="home-erp-nginx-test-api-$$"
cleanup() {
  docker rm -f "$NAME" "$STUB" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

mkdir -p "$WORK/html" "$WORK/stub"
printf '<!doctype html><p>ok</p>\n' > "$WORK/html/index.html"
cp "$ROOT/apps/web/public/manifest.webmanifest" "$WORK/html/"
# App de um módulo: a build escreve a página e o manifesto na pasta própria.
mkdir -p "$WORK/html/app/videos"
printf 'pagina-do-modulo\n' > "$WORK/html/app/videos/index.html"
cp "$ROOT/apps/web/public/manifest.webmanifest" "$WORK/html/app/videos/"
# Stub da API: o nginx do proxy resolve «api» no arranque, por isso tem de existir.
cat > "$WORK/stub/default.conf" <<'CONF'
server {
  listen 3333;
  location / { default_type text/plain; return 200 "api-stub\n"; }
}
CONF

docker network create "$NET" >/dev/null
docker run -d --name "$STUB" --network "$NET" --network-alias api \
  -v "$WORK/stub/default.conf:/etc/nginx/conf.d/default.conf:ro" "$IMAGE" >/dev/null

docker run -d --name "$NAME" --network "$NET" --read-only --tmpfs /tmp --tmpfs /var/cache/nginx \
  -p 127.0.0.1::8080 \
  -v "$ROOT/deploy/nginx.conf:/etc/nginx/conf.d/default.conf:ro" \
  -v "$ROOT/deploy/security-headers.conf:/etc/nginx/security-headers.conf:ro" \
  -v "$WORK/html:/usr/share/nginx/html:ro" \
  "$IMAGE" >/dev/null

PORT="$(docker port "$NAME" 8080/tcp | head -1 | sed 's/.*://')"
BASE="http://127.0.0.1:$PORT"

for _ in $(seq 1 30); do
  curl -fsS "$BASE/healthz" >/dev/null 2>&1 && break
  sleep 1
done

# headers_of <método> <caminho> [cabeçalhos extra…]: cabeçalhos em minúsculas, estado na primeira linha.
headers_of() {
  local method="$1" path="$2"; shift 2
  local args=()
  for h in "$@"; do args+=(-H "$h"); done
  curl -sS -o /dev/null -D - -X "$method" ${args[@]+"${args[@]}"} "$BASE$path" | tr -d '\r' | tr 'A-Z' 'a-z'
}

check() { # <nome> <comando de verificação…>
  local label="$1"; shift
  if "$@"; then echo "ok   $label"; else echo "FAIL $label"; fail=1; fi
}

has_security_headers() { # <cabeçalhos…> em stdin
  local h
  h="$(cat)"
  grep -q '^x-content-type-options: nosniff' <<<"$h" \
    && grep -q '^x-frame-options: deny' <<<"$h" \
    && grep -q '^referrer-policy: same-origin' <<<"$h" \
    && grep -q "^content-security-policy: .*frame-ancestors 'none'" <<<"$h"
}

status_and_body_is() { # <método> <caminho> <estado> <linha do corpo>: o corpo tem de ser o do stub
  local method="$1" path="$2" want="$3" body="$4" out
  out="$(curl -sS -X "$method" -w '\n%{http_code}' "$BASE$path")" || return 1
  [ "$(tail -n1 <<<"$out")" = "$want" ] && grep -qxF "$body" <<<"$(sed '$d' <<<"$out")"
}
status_is() { # <método> <caminho> <estado> [cabeçalhos…]
  local method="$1" path="$2" want="$3"; shift 3
  headers_of "$method" "$path" "$@" | head -1 | grep -q " $want"
}
headers_have_security() { # <método> <caminho> [cabeçalhos…]
  local method="$1" path="$2"; shift 2
  headers_of "$method" "$path" "$@" | has_security_headers
}
csp_has() { # <método> <caminho> <diretiva…>: a CSP contém cada diretiva
  local method="$1" path="$2"; shift 2
  local csp d
  csp="$(headers_of "$method" "$path" | grep '^content-security-policy:' || true)"
  for d in "$@"; do grep -qF "$d" <<<"$csp" || return 1; done
}
manifest_type_is_right() {
  headers_of GET "$1" | grep -q '^content-type: application/manifest+json'
}
readonly_running() {
  [ "$(docker inspect -f '{{.HostConfig.ReadonlyRootfs}}' "$NAME")" = true ] && [ "$(docker inspect -f '{{.State.Running}}' "$NAME")" = true ]
}

check "healthz responde 200" status_is GET /healthz 200
check "healthz tem os cabeçalhos de segurança" headers_have_security GET /healthz
check "página do frontend tem os cabeçalhos de segurança" headers_have_security GET /
check "manifesto da app instalável com o tipo certo" manifest_type_is_right /manifest.webmanifest
check "manifesto da app de um módulo com o tipo certo" manifest_type_is_right /app/videos/manifest.webmanifest
check "manifesto da app de um módulo tem os cabeçalhos de segurança" headers_have_security GET /app/videos/manifest.webmanifest
check "app de um módulo: a entrada devolve a página dela" status_and_body_is GET /app/videos/ 200 pagina-do-modulo
check "app de um módulo: um ecrã dela devolve a página dela" status_and_body_is GET /app/videos/videos 200 pagina-do-modulo
check "app de um módulo: a página tem os cabeçalhos de segurança" headers_have_security GET /app/videos/
check "app inteira instalada devolve a página comum" status_and_body_is GET /app/home-erp/contas 200 '<!doctype html><p>ok</p>'
check "manifesto da app instalável tem os cabeçalhos de segurança" headers_have_security GET /manifest.webmanifest
check "CSP proíbe objetos e base externa (object-src e base-uri)" csp_has GET / "object-src 'none'" "base-uri 'none'"
check "pedido com Content-Encoding recebe 415" status_is POST /api/v1/x 415 'Content-Encoding: gzip'
check "a resposta 415 também tem os cabeçalhos de segurança (RV-08)" headers_have_security POST /api/v1/x 'Content-Encoding: gzip'
check "/api/ encaminha para a API (stub): 200 com o corpo api-stub" status_and_body_is GET /api/v1/health 200 api-stub
check "/api/ devolve também os cabeçalhos de segurança" headers_have_security GET /api/v1/health
check "o contentor só de leitura continua a servir" readonly_running

if [[ "$fail" == 0 ]]; then echo "RESULTADO: todas as verificações passaram"; else echo "RESULTADO: falhou"; fi
exit "$fail"
