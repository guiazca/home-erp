/**
 * Guarda da base de testes de integração.
 *
 * Estes testes criam e apagam dados (e alguns fazem TRUNCATE ou terminam ligações), por isso
 * só podem correr contra uma base descartável, local, cujo nome termina em `_it`. Duas
 * condições, ambas obrigatórias:
 *
 *  - o anfitrião é de loopback (127.0.0.1, localhost ou ::1): nunca um servidor remoto ou
 *    de rede local, mesmo que o nome da base pareça de teste;
 *  - o último segmento do caminho (o nome da base) termina em `_it`.
 *
 * Devolve a URL validada. Não tem exceções para «ambientes de confiança»: quem quiser outro
 * alvo que o altere no código, à vista de todos.
 */
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
/** Query parameters the integration URL may carry: only the documented schema. */
const ALLOWED_QUERY = new Set(['schema']);

export function assertDisposableDatabaseUrl(raw: string | undefined): string {
  if (!raw) throw new Error('Defina TEST_DATABASE_URL (base descartável, ex.: homeerp_it).');

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('TEST_DATABASE_URL não é um URL válido.');
  }

  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw new Error('TEST_DATABASE_URL tem de ser um URL postgresql://.');
  }
  if (!LOOPBACK.has(url.hostname)) {
    throw new Error('TEST_DATABASE_URL tem de apontar a um anfitrião de loopback (127.0.0.1, localhost ou ::1).');
  }

  let name: string;
  try {
    name = decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) ?? '');
  } catch {
    throw new Error('TEST_DATABASE_URL tem um nome de base com percent-encoding inválido.');
  }
  if (!name.endsWith('_it')) {
    throw new Error('TEST_DATABASE_URL tem de apontar a uma base terminada em _it.');
  }

  // Only documented parameters pass. A driver may read host or hostaddr from the query string and
  // connect elsewhere, so the loopback check above would be bypassed (senior review L4-06).
  for (const key of url.searchParams.keys()) {
    if (!ALLOWED_QUERY.has(key)) {
      throw new Error(`TEST_DATABASE_URL tem um parâmetro de query não permitido: ${key}.`);
    }
  }

  return raw;
}
