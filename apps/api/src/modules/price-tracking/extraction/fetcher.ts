import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { Readable, pipeline } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { isPrivateAddress, validateTargetUrl, type UrlRejection } from './safe-url';

export const MAX_REDIRECTS = 3;
export const MAX_BODY_BYTES = 2 * 1024 * 1024;
export const REQUEST_TIMEOUT_MS = 10_000;
export const USER_AGENT = 'HomeERP-PriceTracker/1.0 (self-hosted; contact: owner)';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export type RawResponse = { status: number; headers: Record<string, string>; body: ReadableStream<Uint8Array> | null };
/**
 * Performs one request without following redirects, connecting only to `addresses`: the ones that were
 * checked. Resolving the name again would let it answer with a private address the second time
 * (DNS rebinding, senior review L03-02). Injected so tests never reach the network.
 */
export type Transport = (url: string, signal: AbortSignal, addresses: string[]) => Promise<RawResponse>;
/** Returns every address a host name resolves to. */
export type Resolve = (hostname: string) => Promise<string[]>;

export type FetchDeps = { transport: Transport; resolve: Resolve; timeoutMs?: number };

export type FetchFailureReason =
  UrlRejection | 'dns' | 'redirects' | 'too-large' | 'rate-limited' | 'challenge' | 'blocked' | 'http-status' | 'timeout' | 'network';

export type FetchFailure = { ok: false; reason: FetchFailureReason; status?: number };
export type FetchResult = { ok: true; status: number; url: string; text: string } | FetchFailure;

/** Reads the whole body; null when it is over `max`. Throws when `signal` aborts, even if the stream never ends. */
async function readLimited(stream: ReadableStream<Uint8Array> | null, max: number, signal: AbortSignal): Promise<string | null> {
  if (!stream) return '';
  const reader = stream.getReader();
  // Cancelling ends the pending read, so a stream that ignores the signal cannot hold the request.
  signal.addEventListener('abort', () => void reader.cancel().catch(() => undefined), { once: true });
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    signal.throwIfAborted();
    const { done, value } = await reader.read();
    signal.throwIfAborted();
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
 * every resolved address is checked and is the one connected to, redirects are followed by
 * hand, and the body is size-limited. The time limit of each hop covers the body too. Challenges and refusals are reported, never worked around.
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
    // Cleared only after the body: a server that sends it drop by drop must not hold the request (L03-01).
    const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? REQUEST_TIMEOUT_MS);
    let res: RawResponse | undefined;
    try {
      res = await deps.transport(check.url, controller.signal, addresses);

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

      const text = await readLimited(res.body, MAX_BODY_BYTES, controller.signal);
      if (text === null) return { ok: false, reason: 'too-large', status: res.status };
      return { ok: true, status: res.status, url: check.url, text };
    } catch {
      const reason = controller.signal.aborted ? 'timeout' : 'network';
      return res ? { ok: false, reason, status: res.status } : { ok: false, reason };
    } finally {
      clearTimeout(timer);
      // An unread body would keep its connection open. One already read, or locked, refuses this.
      void res?.body?.cancel().catch(() => undefined);
    }
  }
  return { ok: false, reason: 'redirects' };
}

/** Answers every lookup with the addresses already checked, so the connection cannot go anywhere else. */
function pinnedLookup(addresses: string[]): LookupFunction {
  const entries = addresses.map((address) => ({ address, family: isIP(address) }));
  return (_hostname, options, callback) => {
    const [first] = entries;
    if (!first) return callback(new Error('no address'), '', 0);
    if (options.all) return callback(null, entries);
    callback(null, first.address, first.family);
  };
}

function decoded(res: IncomingMessage): Readable {
  const encoding = res.headers['content-encoding']?.trim().toLowerCase();
  const decoder =
    encoding === 'gzip' || encoding === 'x-gzip'
      ? createGunzip()
      : encoding === 'deflate'
        ? createInflate()
        : encoding === 'br'
          ? createBrotliDecompress()
          : null;
  // The error reaches whoever reads the decoder; the callback only keeps it from being unhandled.
  return decoder ? pipeline(res, decoder, () => undefined) : res;
}

/**
 * Default transport. The host name still goes in `Host` and in the TLS handshake, so the certificate is
 * verified as usual; only the address is fixed. Redirects are handled by safeFetch. No connection is
 * reused: a pooled one could belong to an earlier check.
 */
export const fetchTransport: Transport = (url, signal, addresses) =>
  new Promise((resolve, reject) => {
    const request = url.startsWith('https:') ? httpsRequest : httpRequest;
    const req = request(
      url,
      {
        signal,
        agent: false,
        lookup: pinnedLookup(addresses),
        headers: {
          'user-agent': USER_AGENT,
          accept: 'text/html,application/xhtml+xml,application/json;q=0.9',
          'accept-encoding': 'gzip, deflate, br',
        },
      },
      (res) => {
        const headers: Record<string, string> = {};
        for (const [key, value] of Object.entries(res.headers)) {
          if (value !== undefined) headers[key] = Array.isArray(value) ? value.join(', ') : value;
        }
        resolve({ status: res.statusCode ?? 0, headers, body: Readable.toWeb(decoded(res)) as ReadableStream<Uint8Array> });
      },
    );
    req.on('error', reject);
    req.end();
  });
