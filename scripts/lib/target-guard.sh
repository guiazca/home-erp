# Guarda de destino dos smoke tests em bash (L12-17, L11-03, L13-14/15). Ver target-guard.mjs.
# assert_local_target <url>: sai com erro se o host não for local, salvo
# HOME_ERP_ALLOW_REMOTE_SMOKE=1, que também avisa no ecrã.
assert_local_target() {
  local url="$1"
  if [[ "$url" =~ ^https?://(127\.0\.0\.1|localhost|\[::1\]|[A-Za-z0-9.-]+\.localhost)(:[0-9]+)?(/|$) ]]; then
    return 0
  fi
  if [[ "${HOME_ERP_ALLOW_REMOTE_SMOKE:-}" == 1 ]]; then
    echo "AVISO: smoke test contra um alvo não local ($url), autorizado por HOME_ERP_ALLOW_REMOTE_SMOKE=1." >&2
    return 0
  fi
  echo "recusado: $url não é local. Os smoke tests escrevem dados. Usa 127.0.0.1 ou define HOME_ERP_ALLOW_REMOTE_SMOKE=1 depois de confirmar o alvo." >&2
  exit 1
}
