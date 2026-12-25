import { describe, expect, it, vi } from 'vitest';
import { MAX_BODY_BYTES, MAX_REDIRECTS, type FetchDeps, type RawResponse, safeFetch, checkRobots, RobotsCache } from './fetcher';

const PUBLIC = '93.184.216.34';
const PRIVATE = '10.0.0.5';

function body(text: string): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });
}

function response(status: number, text = '', headers: Record<string, string> = {}): RawResponse {
  return { status, headers, body: body(text) };
}

function deps(
  routes: Record<string, RawResponse | (() => RawResponse)>,
  dnsMap: Record<string, string[]> = {},
): FetchDeps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    resolve: (host) => Promise.resolve(dnsMap[host] ?? [PUBLIC]),
    transport: (url) => {
      calls.push(url);
      const route = routes[url];
      if (!route) return Promise.reject(new Error(`sem rota para ${url}`));
      return Promise.resolve(typeof route === 'function' ? route() : route);
    },
  };
}

describe('safeFetch', () => {
  it('returns the body of a public page', async () => {
    const d = deps({ 'https://shop.example.eu/p/1': response(200, '<html>ok</html>') });
    await expect(safeFetch('https://shop.example.eu/p/1', d)).resolves.toEqual({
      ok: true,
      status: 200,
      url: 'https://shop.example.eu/p/1',
      text: '<html>ok</html>',
    });
  });

  it('refuses a name that resolves to a private address, before any request', async () => {
    const d = deps({}, { 'loja.example.eu': [PRIVATE] });
    await expect(safeFetch('https://loja.example.eu/p', d)).resolves.toEqual({ ok: false, reason: 'host' });
    expect(d.calls).toEqual([]);
  });

  it('refuses a redirect to a private address and never requests it', async () => {
    const d = deps(
      { 'https://shop.example.eu/a': response(302, '', { location: 'https://interno.example.eu/x' }) },
      { 'interno.example.eu': [PRIVATE] },
    );
    await expect(safeFetch('https://shop.example.eu/a', d)).resolves.toEqual({ ok: false, reason: 'host' });
    expect(d.calls).toEqual(['https://shop.example.eu/a']);
  });

  it('refuses a redirect to a non-default port', async () => {
    const d = deps({ 'https://shop.example.eu/a': response(301, '', { location: 'https://shop.example.eu:8443/b' }) });
    await expect(safeFetch('https://shop.example.eu/a', d)).resolves.toEqual({ ok: false, reason: 'port' });
  });

  it('stops after the redirect limit', async () => {
    const routes: Record<string, RawResponse> = {};
    for (let i = 0; i <= MAX_REDIRECTS; i++) {
      routes[`https://shop.example.eu/r${i}`] = response(302, '', { location: `https://shop.example.eu/r${i + 1}` });
    }
    await expect(safeFetch('https://shop.example.eu/r0', deps(routes))).resolves.toEqual({ ok: false, reason: 'redirects' });
  });

  it('refuses bodies over the size limit', async () => {
    const big = 'a'.repeat(MAX_BODY_BYTES + 1);
    const d = deps({ 'https://shop.example.eu/big': response(200, big) });
    await expect(safeFetch('https://shop.example.eu/big', d)).resolves.toEqual({ ok: false, reason: 'too-large', status: 200 });
  });

  it('reports rate limiting as such, so the caller backs off', async () => {
    const d = deps({ 'https://shop.example.eu/p': response(429) });
    await expect(safeFetch('https://shop.example.eu/p', d)).resolves.toEqual({ ok: false, reason: 'rate-limited', status: 429 });
  });

  it('reports a challenge page without trying to solve it', async () => {
    const d = deps({ 'https://shop.example.eu/p': response(403, '', { 'cf-mitigated': 'challenge' }) });
    await expect(safeFetch('https://shop.example.eu/p', d)).resolves.toEqual({ ok: false, reason: 'challenge', status: 403 });
  });

  it('reports a plain refusal as blocked', async () => {
    const d = deps({ 'https://shop.example.eu/p': response(403) });
    await expect(safeFetch('https://shop.example.eu/p', d)).resolves.toEqual({ ok: false, reason: 'blocked', status: 403 });
  });

  it('turns transport errors into a network failure, not an exception', async () => {
    const d: FetchDeps = {
      resolve: () => Promise.resolve([PUBLIC]),
      transport: vi.fn(() => Promise.reject(new Error('ECONNRESET'))),
    };
    await expect(safeFetch('https://shop.example.eu/p', d)).resolves.toEqual({ ok: false, reason: 'network' });
  });
});

describe('checkRobots', () => {
  const page = 'https://shop.example.eu/produto/1';

  it('allows when robots.txt is missing', async () => {
    const d = deps({ 'https://shop.example.eu/robots.txt': response(404) });
    await expect(checkRobots(page, d, new RobotsCache())).resolves.toEqual({ allowed: true });
  });

  it('applies the rules that apply to our token', async () => {
    const d = deps({ 'https://shop.example.eu/robots.txt': response(200, 'User-agent: *\nDisallow: /produto') });
    await expect(checkRobots(page, d, new RobotsCache())).resolves.toEqual({ allowed: false, reason: 'disallowed' });
  });

  it('caches robots.txt per origin', async () => {
    const d = deps({ 'https://shop.example.eu/robots.txt': response(200, 'User-agent: *\nDisallow:') });
    const cache = new RobotsCache();
    await checkRobots(page, d, cache);
    await checkRobots('https://shop.example.eu/outro', d, cache);
    expect(d.calls.filter((u) => u.endsWith('/robots.txt'))).toHaveLength(1);
  });

  it('refuses while robots.txt is unavailable, so a server error never opens the gate', async () => {
    const d = deps({ 'https://shop.example.eu/robots.txt': response(503) });
    await expect(checkRobots(page, d, new RobotsCache())).resolves.toEqual({ allowed: false, reason: 'robots-unavailable' });
  });

  it('treats a robots.txt challenge (403 with cf-mitigated) as unavailable, never as a missing file', async () => {
    const d = deps({ 'https://shop.example.eu/robots.txt': response(403, '', { 'cf-mitigated': 'challenge' }) });
    await expect(checkRobots(page, d, new RobotsCache())).resolves.toEqual({ allowed: false, reason: 'robots-unavailable' });
  });
});
