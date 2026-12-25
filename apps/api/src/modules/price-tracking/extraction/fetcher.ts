import { isPathAllowed } from './robots';
import { isPrivateAddress, validateTargetUrl, type UrlRejection } from './safe-url';

export const MAX_REDIRECTS = 3;
export const MAX_BODY_BYTES = 2 * 1024 * 1024;
export const REQUEST_TIMEOUT_MS = 10_000;
export const USER_AGENT = 'HomeERP-PriceTracker/1.0 (self-hosted; contact: owner)';
/** Product token used to read robots.txt. Keep in step with USER_AGENT. */
export const ROBOTS_PRODUCT_NAME = 'HomeERPPriceTracker';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const ROBOTS_TTL_MS = 24 * 60 * 60 * 1000;
const ROBOTS_UNAVAILABLE_TTL_MS = 60 * 60 * 1000;

export type RawResponse = { status: number; headers: Record<string, string>; body: ReadableStream<Uint8Array> | null };
/** Performs one request without following redirects. Injected so tests never reach the network. */
export type Transport = (url: string, signal: AbortSignal) => Promise<RawResponse>;
/** Returns every address a host name resolves to. */
export type Resolve = (hostname: string) => Promise<string[]>;

export type FetchDeps = { transport: Transport; resolve: Resolve; timeoutMs?: number };

export type FetchFailureReason =
  UrlRejection | 'dns' | 'redirects' | 'too-large' | 'rate-limited' | 'challenge' | 'blocked' | 'http-status' | 'timeout' | 'network';

export type FetchFailure = { ok: false; reason: FetchFailureReason; status?: number };
export type FetchResult = { ok: true; status: number; url: string; text: string } | FetchFailure;

async function readLimited(stream: ReadableStream<Uint8Array> | null, max: number): Promise<string | null> {
  if (!stream) return '';
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/**
 * Fetches one public page under the network rules of ADR-0053: every hop is validated,
 * every resolved address is checked, redirects are followed by hand, and the body is
 * size-limited. Challenges and refusals are reported, never worked around.
 */
export async function safeFetch(rawUrl: string, deps: FetchDeps): Promise<FetchResult> {
  let current = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const check = validateTargetUrl(current);
    if (!check.ok) return { ok: false, reason: check.reason };
    const host = new URL(check.url).hostname.replace(/^\[|\]$/g, '');

    let addresses: string[];
    try {
      addresses = await deps.resolve(host);
    } catch {
      return { ok: false, reason: 'dns' };
    }
    if (addresses.length === 0 || addresses.some((ip) => isPrivateAddress(ip))) return { ok: false, reason: 'host' };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? REQUEST_TIMEOUT_MS);
    let res: RawResponse;
    try {
      res = await deps.transport(check.url, controller.signal);
    } catch (error) {
      const aborted = error instanceof Error && error.name === 'AbortError';
      return { ok: false, reason: aborted ? 'timeout' : 'network' };
    } finally {
      clearTimeout(timer);
    }

    if (REDIRECT_STATUSES.has(res.status)) {
      const location = res.headers.location;
      if (!location) return { ok: false, reason: 'http-status', status: res.status };
      current = new URL(location, check.url).href;
      continue;
    }
    if (res.status === 429) return { ok: false, reason: 'rate-limited', status: res.status };
    if (res.headers['cf-mitigated'] === 'challenge') return { ok: false, reason: 'challenge', status: res.status };
    if (res.status === 401 || res.status === 403) return { ok: false, reason: 'blocked', status: res.status };
    if (res.status < 200 || res.status > 299) return { ok: false, reason: 'http-status', status: res.status };

    let text: string | null;
    try {
      text = await readLimited(res.body, MAX_BODY_BYTES);
    } catch {
      return { ok: false, reason: 'network', status: res.status };
    }
    if (text === null) return { ok: false, reason: 'too-large', status: res.status };
    return { ok: true, status: res.status, url: check.url, text };
  }
  return { ok: false, reason: 'redirects' };
}

type RobotsEntry = { expiresAt: number; text: string | null; unavailable: boolean };

/** robots.txt per origin, cached for a day, or an hour when the server failed. */
export class RobotsCache {
  private readonly entries = new Map<string, RobotsEntry>();
  constructor(private readonly now: () => number = Date.now) {}

  get(origin: string): RobotsEntry | undefined {
    const entry = this.entries.get(origin);
    if (!entry || entry.expiresAt <= this.now()) return undefined;
    return entry;
  }

  set(origin: string, text: string | null, unavailable: boolean): RobotsEntry {
    const ttl = unavailable ? ROBOTS_UNAVAILABLE_TTL_MS : ROBOTS_TTL_MS;
    const entry = { expiresAt: this.now() + ttl, text, unavailable };
    this.entries.set(origin, entry);
    return entry;
  }
}

export type RobotsVerdict = { allowed: true } | { allowed: false; reason: 'disallowed' | 'robots-unavailable' };

/**
 * Applies robots.txt before a product page is requested. A missing file allows the page;
 * a server error or an unreachable file refuses it until the cache expires, so a failing
 * server never becomes an open gate.
 */
export async function checkRobots(pageUrl: string, deps: FetchDeps, cache: RobotsCache): Promise<RobotsVerdict> {
  const url = new URL(pageUrl);
  const origin = url.origin;
  let entry = cache.get(origin);

  if (!entry) {
    const result = await safeFetch(`${origin}/robots.txt`, deps);
    if (result.ok) {
      entry = cache.set(origin, result.text, false);
    } else if (result.reason === 'challenge' || result.reason === 'blocked' || result.reason === 'rate-limited') {
      // A challenge or refusal says nothing about the rules: never read it as "no file".
      entry = cache.set(origin, null, true);
    } else if (result.status !== undefined && result.status >= 400 && result.status < 500) {
      entry = cache.set(origin, null, false);
    } else {
      entry = cache.set(origin, null, true);
    }
  }

  if (entry.unavailable) return { allowed: false, reason: 'robots-unavailable' };
  if (entry.text === null) return { allowed: true };
  const path = `${url.pathname}${url.search}`;
  return isPathAllowed(entry.text, ROBOTS_PRODUCT_NAME, path) ? { allowed: true } : { allowed: false, reason: 'disallowed' };
}

/** Default transport: plain fetch with redirects handled by safeFetch, never by the runtime. */
export const fetchTransport: Transport = async (url, signal) => {
  const res = await fetch(url, {
    redirect: 'manual',
    signal,
    headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml,application/json;q=0.9' },
  });
  const headers: Record<string, string> = {};
  res.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  return { status: res.status, headers, body: res.body };
};
