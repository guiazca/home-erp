// Exact arithmetic (BigInt micro-units), civil dates, seeded PRNG, HTTP client.
// Independent of application code. No dependencies.

export const SCALE = 1_000_000n;

/** "-12.34" -> -12340000n. Throws on anything that is not a plain decimal with <= 6 places. */
export function D(s) {
  if (typeof s === 'bigint') return s;
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(s));
  if (!m) throw new Error(`not a plain decimal string: ${JSON.stringify(s)}`);
  const frac = m[3] ?? '';
  if (frac.length > 6 && /[1-9]/.test(frac.slice(6))) throw new Error(`more than 6 decimals: ${s}`);
  const v = BigInt(m[2]) * SCALE + BigInt((frac + '000000').slice(0, 6));
  return m[1] ? -v : v;
}

export function S(v) {
  const neg = v < 0n;
  const a = neg ? -v : v;
  return `${neg ? '-' : ''}${a / SCALE}.${String(a % SCALE).padStart(6, '0')}`;
}

/** Integer division rounded half to even (den > 0). */
export function divHalfEven(num, den) {
  if (den < 0n) { num = -num; den = -den; }
  const neg = num < 0n;
  const a = neg ? -num : num;
  let q = a / den;
  const r = a % den;
  if (r * 2n > den || (r * 2n === den && q % 2n === 1n)) q += 1n;
  return neg ? -q : q;
}

/** Rate string with up to 12 places -> BigInt scaled 1e12. */
export function R(s) {
  const m = /^(\d+)(?:\.(\d{1,12}))?$/.exec(s);
  if (!m) throw new Error(`bad rate ${s}`);
  return BigInt(m[1]) * 10n ** 12n + BigInt(((m[2] ?? '') + '000000000000').slice(0, 12));
}
export const convert = (micro, rate) => divHalfEven(micro * rate, 10n ** 12n);

export const sum = (list) => list.reduce((a, b) => a + b, 0n);
export const maxB = (a, b) => (a > b ? a : b);
export const minB = (a, b) => (a < b ? a : b);
export const absB = (a) => (a < 0n ? -a : a);

/** cents (BigInt) -> micro */
export const cents = (c) => BigInt(c) * 10_000n;

/** Split a 2-decimal amount into n parts: parts differ by at most one cent, extra cents on the LAST parts. */
export function splitCents(totalMicro, n) {
  const c = totalMicro / 10_000n;
  const base = c / BigInt(n);
  const rem = Number(c - base * BigInt(n));
  return Array.from({ length: n }, (_, i) => (base + (i >= n - rem ? 1n : 0n)) * 10_000n);
}

// ---------------------------------------------------------------- dates
export const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const p2 = (n) => String(n).padStart(2, '0');
/** y, 1-based month index may overflow; day clamped to month length. */
export function ymd(y, m, d) {
  const idx = y * 12 + (m - 1);
  const yy = Math.floor(idx / 12);
  const mm = (idx % 12) + 1;
  return `${yy}-${p2(mm)}-${p2(Math.min(d, dim(yy, mm)))}`;
}
export const parts = (iso) => iso.split('-').map(Number);
export const ymOf = (iso) => iso.slice(0, 7);
export const monthEnd = (ym) => { const [y, m] = parts(ym); return `${ym}-${p2(dim(y, m))}`; };
export const addYm = (ym, n) => { const [y, m] = parts(ym); return ymd(y, m + n, 1).slice(0, 7); };
export const addDaysIso = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
export const monthsRange = (a, b) => { const out = []; for (let m = a; m <= b; m = addYm(m, 1)) out.push(m); return out; };

/** Card cycle (docs/operations/08): purchase <= closing date of its month -> that statement, else next month. */
export function cycleOf(date, closingDay) {
  const [y, m] = parts(date);
  const closing = ymd(y, m, closingDay);
  return date <= closing ? closing : ymd(y, m + 1, closingDay);
}
export const closingIn = (ym, closingDay) => { const [y, m] = parts(ym); return ymd(y, m, closingDay); };
export function dueFor(closing, closingDay, dueDay) {
  const [y, m] = parts(closing);
  return dueDay > closingDay ? ymd(y, m, dueDay) : ymd(y, m + 1, dueDay);
}

// ---------------------------------------------------------------- PRNG (mulberry32 over a hashed seed)
export function makeRng(seed) {
  let h = 2166136261 >>> 0;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  let a = h;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  return {
    next,
    int,
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
    /** random 2-decimal amount in [lo, hi] units */
    money: (lo, hi) => S(cents(int(Math.round(lo * 100), Math.round(hi * 100)))),
  };
}

// ---------------------------------------------------------------- HTTP
export const stats = { requests: 0, server5xx: [] };

export function createClient(base) {
  let cookie = '';
  async function raw(method, path, body) {
    stats.requests += 1;
    let res;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch(`${base}/api/v1${path}`, {
          method,
          headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          redirect: 'manual',
        });
        break;
      } catch (e) {
        if (method !== 'GET' || attempt >= 2) throw e;
      }
    }
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* CSV */ }
    if (res.status >= 500) stats.server5xx.push({ method, path, status: res.status, body, response: text.slice(0, 400) });
    return { status: res.status, json, text };
  }
  return {
    raw,
    get: (p) => raw('GET', p),
    post: (p, b) => raw('POST', p, b ?? {}),
    patch: (p, b) => raw('PATCH', p, b ?? {}),
    put: (p, b) => raw('PUT', p, b ?? {}),
    del: (p, b) => raw('DELETE', p, b),
    /** call that must succeed */
    async ok(method, path, body) {
      const r = await raw(method, path, body);
      if (r.status >= 300) throw new Error(`${method} ${path} -> ${r.status} ${r.text.slice(0, 500)} body=${JSON.stringify(body)}`);
      return r.json ?? r.text;
    },
    cookie: () => cookie,
    setCookie: (c) => { cookie = c; },
  };
}

export const PASSWORD = 'qa-synthetic-password-123';
