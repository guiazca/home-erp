// Cliente mínimo para os testes de auditoria: cookie jar + asserções. Sem dependências.
const REQUEST_TIMEOUT_MS = 30_000;
/** Routes that record money require an idempotency key (financial audit, FIN-009). */
const MONEY_ROUTE =
  /^\/finance\/(transactions\/(expense|income|transfer|card-payment|card-refund|installment-purchase)|benefit-cards\/[^/]+\/(top-ups|purchases(\/[^/]+\/reversals)?))$/;

export function createClient(base, { legacyFinance = false } = {}) {
  // A new key per call, unless the script states one. Old versions (legacy) take the body as it is.
  const keyed = (path, body) => (!legacyFinance && MONEY_ROUTE.test(path) ? { idempotencyKey: crypto.randomUUID(), ...body } : body);
  let cookie = '';
  // Name -> "name=value". Cookies accumulate across responses (senior review L11-22).
  const jar = new Map();
  async function raw(method, path, body, extraHeaders = {}) {
    // Versões antes de /api/v1/finance expõem os recursos financeiros na raiz.
    const route = legacyFinance ? path.replace(/^\/finance\//, '/') : path;
    // Bytes travel as they are (attachments); anything else travels as JSON.
    const binary = body instanceof Uint8Array;
    const res = await fetch(`${base}/api/v1${route}`, {
      method,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        ...(body !== undefined && !binary ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { cookie } : {}),
        ...extraHeaders,
      },
      body: body === undefined || binary ? body : JSON.stringify(body),
      redirect: 'manual',
    });
    const set = res.headers.getSetCookie?.() ?? [];
    for (const header of set) {
      const [pair, ...attributes] = header.split(';');
      const name = pair.split('=')[0].trim();
      const maxAge = attributes.map((a) => a.trim()).find((a) => /^max-age=/i.test(a));
      // Max-Age=0 removes the cookie; it is not kept as "name=".
      if (maxAge && Number(maxAge.split('=')[1]) <= 0) jar.delete(name);
      else jar.set(name, pair.trim());
    }
    cookie = [...jar.values()].join('; ');
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* não JSON (ex.: CSV) */
    }
    return { status: res.status, json, text, headers: res.headers, setCookie: set };
  }
  return {
    raw,
    get: (p) => raw('GET', p),
    post: (p, b) => raw('POST', p, keyed(p, b ?? {})),
    patch: (p, b) => raw('PATCH', p, b ?? {}),
    put: (p, b) => raw('PUT', p, b ?? {}),
    del: (p, b) => raw('DELETE', p, b),
    clear: () => {
      cookie = '';
    },
  };
}

// JSON.stringify turns undefined and NaN into the same values as missing or null, so a check
// on them must not pass. Such values are refused as expectations and count as mismatches as actuals.
function comparable(value) {
  if (value === undefined) return false;
  if (typeof value === 'number' && !Number.isFinite(value)) return false;
  return true;
}

export function createChecker(title) {
  let pass = 0;
  const failures = [];
  const G = '\x1b[0;32m',
    R = '\x1b[0;31m',
    N = '\x1b[0m';
  return {
    section: (s) => console.log(`\n${s}`),
    // Uma secção saltada conta como falha: sem isto o relatório dava «0 falhas» e código 0 (L12-10).
    skip(label) {
      failures.push(`saltado: ${label}`);
      console.log(`${R} SALTADO ${N}${label}`);
    },
    check(...args) {
      const [label, expected, actual] = args;
      // A callback is never called here, and JSON.stringify makes it equal to a missing value: such a
      // check always passed (senior review L14-01).
      if (args.length !== 3 || typeof expected === 'function' || typeof actual === 'function') {
        throw new TypeError(`check(label, expected, actual) needs the two values to compare: ${label}`);
      }
      const ok = comparable(expected) && comparable(actual) && JSON.stringify(expected) === JSON.stringify(actual);
      if (ok) {
        pass++;
        console.log(`${G}  ok  ${N}${label} (${JSON.stringify(actual)})`);
      } else {
        failures.push(label);
        console.log(`${R} FAIL ${N}${label}\n      esperado: ${JSON.stringify(expected)}\n      obtido:   ${JSON.stringify(actual)}`);
      }
    },
    failed: () => failures.length,
    done() {
      console.log(`\n${failures.length ? R : G}${pass} verificações passaram, ${failures.length} falhas${N} — ${title}`);
      process.exit(failures.length ? 1 : 0);
    },
  };
}

export const money = (v) => Number(v).toFixed(2);
let n = 0;
export const uniqueEmail = (p) => `${p}-${Date.now()}-${++n}@exemplo.local`;
export const PASSWORD = 'palavra-passe-de-teste-123';
