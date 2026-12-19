#!/bin/sh
# Arranque do contentor web (ADR-0042): o tema da instalação vem de HOME_ERP_THEME.
# Escreve /tmp/home-erp/config.js, servido pelo nginx em /config.js. A lista de temas
# válidos está só em apps/web/src/themes/registry.ts: a aplicação ignora ids desconhecidos.
# Aqui basta recusar caracteres que não são um id (evita injeção no JavaScript gerado).
set -eu
THEME="${HOME_ERP_THEME:-auto}"
case "$THEME" in
  ""|*[!a-z-]*)
    echo "HOME_ERP_THEME inválido: '$THEME' (use apenas letras minúsculas e hífen)" >&2
    exit 1 ;;
esac
mkdir -p /tmp/home-erp
printf 'window.__HOME_ERP_CONFIG__ = { theme: "%s" };\n' "$THEME" > /tmp/home-erp/config.js
