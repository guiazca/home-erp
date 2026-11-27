// usage: node login-path-bypass.mjs <nginxPort>
// With a 250ms-slow stub upstream, fire 12 CONCURRENT requests at each path
// spelling. If the xff-0.3.0 `limit_conn erp_login 1` location matches, at most
// 1 of the 12 gets a real (200) answer at a time and most come back 429/busy;
// if the path falls through to the generic unlimited /api/ location, all 12
// return 200 concurrently. "evaluated" counts non-429 responses.
const port = Number(process.argv[2]);
const base = `http://127.0.0.1:${port}`;
async function fire(path, n = 12) {
  const res = await Promise.allSettled(Array.from({ length: n }, () => fetch(base + path, { method: 'POST', redirect: 'manual' }).then((r) => r.status).catch(() => 0)));
  const statuses = res.map((r) => (r.status === 'fulfilled' ? r.value : 0));
  return statuses;
}
const paths = {
  canonical: '/api/v1/auth/login',
  canonical_slash: '/api/v1/auth/login/',
  upper: '/API/V1/AUTH/LOGIN',
  mixed: '/Api/v1/Auth/Login',
  known_bslash_hash: '/api/v1/auth/\\..#/login',
  known_variant2: '/api/v1/auth/%5c..%23/login',
  double_slash: '/api//v1/auth/login',
  trailing_dot: '/api/v1/auth/login.',
  dot_segment: '/api/v1/./auth/login',
  dotdot_segment: '/api/v1/auth/x/../login',
  encoded_slash: '/api/v1/auth%2Flogin',
  encoded_dot_segment: '/api/v1/auth/%2e/login',
  encoded_dotdot: '/api/v1/auth/x/%2e%2e/login',
  semicolon: '/api/v1/auth/login;x',
  query: '/api/v1/auth/login?x=1',
  trailing_space_enc: '/api/v1/auth/login%20',
  null_enc: '/api/v1/auth/login%00',
  backslash_only: '/api/v1/auth\\login',
  double_backslash: '/api\\v1\\auth\\login',
  hash_only: '/api/v1/auth/login#',
  hash_segment: '/api/v1/auth/#/login',
  unicode_slash: '/api/v1/auth%c0%afauth/login',
  case_login_upper_only: '/api/v1/auth/LOGIN',
  extra_segment: '/api/v1/auth/login/extra',
  percent_encoded_everything: '%2fapi%2fv1%2fauth%2flogin',
};
const results = {};
for (const [name, p] of Object.entries(paths)) {
  const statuses = await fire(p);
  const ok200 = statuses.filter((s) => s === 200).length;
  const n429 = statuses.filter((s) => s === 429).length;
  const n404 = statuses.filter((s) => s === 404).length;
  const other = statuses.filter((s) => ![200, 429, 404].includes(s));
  results[name] = { path: p, statuses, ok200, n429, n404, other };
  const limited = n429 >= 8; // the canonical, protected case: almost all refused
  console.log(`${name.padEnd(24)} ${p.padEnd(42)} -> 200:${ok200} 429:${n429} 404:${n404} other:${JSON.stringify(other)}  ${limited ? 'LIMITED (ok)' : ok200 >= 8 ? '*** BYPASS (unlimited) ***' : 'inconclusive'}`);
}
