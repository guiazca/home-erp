// Guarda de destino dos smoke tests (L12-17, L11-03, L13-15): estes scripts criam
// utilizadores, households e transações. Só aceitam um host local, salvo confirmação
// explícita por variável de ambiente, e dizem sempre qual é o alvo.
const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\]|[a-z0-9-]+(\.[a-z0-9-]+)*\.localhost)$/i;

/** Devolve o URL (sem barra final) ou lança erro se o host não for local sem confirmação. */
export function assertLocalTarget(raw, env = process.env) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`alvo inválido: ${raw}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`alvo sem http(s): ${raw}`);
  }
  if (LOCAL_HOST.test(url.hostname)) return raw.replace(/\/+$/, '');
  if (env.HOME_ERP_ALLOW_REMOTE_SMOKE === '1') {
    console.error(`AVISO: smoke test contra host não local (${url.hostname}), autorizado por HOME_ERP_ALLOW_REMOTE_SMOKE=1.`);
    return raw.replace(/\/+$/, '');
  }
  throw new Error(
    `recusado: ${url.hostname} não é local. Os smoke tests escrevem dados. Usa 127.0.0.1 ou define HOME_ERP_ALLOW_REMOTE_SMOKE=1 depois de confirmar o alvo.`,
  );
}
