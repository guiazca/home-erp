#!/bin/sh
# Arranque do contentor web (ADR-0042). Escreve /tmp/home-erp/config.js, servido pelo nginx
# em /config.js, com o tema da instalação (HOME_ERP_THEME) e os temas montados em
# /srv/home-erp-themes (um ficheiro <id>.css por tema). Os ids válidos são validados
# na aplicação, que ignora os desconhecidos. Aqui só se recusa o que não é um id seguro.
set -eu
THEME="${HOME_ERP_THEME:-auto}"
case "$THEME" in
  ""|*[!a-z0-9-]*)
    echo "HOME_ERP_THEME inválido: '$THEME' (use apenas letras minúsculas, dígitos e hífen)" >&2
    exit 1 ;;
esac
DIR=/srv/home-erp-themes
IDS=""
if [ -d "$DIR" ]; then
  for file in "$DIR"/*.css; do
    [ -f "$file" ] || continue
    id=$(basename "$file" .css)
    case "$id" in
      ""|-*|*[!a-z0-9-]*) echo "tema ignorado (nome inválido): $id" >&2; continue ;;
    esac
    IDS="${IDS:+$IDS, }\"$id\""
  done
fi
mkdir -p /tmp/home-erp
printf 'window.__HOME_ERP_CONFIG__ = { theme: "%s", themes: [%s] };\n' "$THEME" "$IDS" > /tmp/home-erp/config.js
