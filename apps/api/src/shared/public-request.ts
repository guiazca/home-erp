import { lookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { isPrivateAddress } from './ip-address';

/**
 * One POST to an https address that came from outside (a link in an e-mail). The name is resolved
 * first, every address must be public, and the connection goes to the addresses that were checked,
 * so the name cannot answer with a private one the second time. Redirects are not followed and the
 * answer body is discarded.
 */

export type ResolveHost = (hostname: string) => Promise<string[]>;
export type SendPost = (input: {
  url: URL;
  body: string;
  contentType: string;
  addresses: string[];
  signal: AbortSignal;
}) => Promise<number>;

export interface PublicPostDeps {
  timeoutMs: number;
  resolve?: ResolveHost;
  send?: SendPost;
}

const resolveAll: ResolveHost = async (hostname) => (await lookup(hostname, { all: true })).map((entry) => entry.address);

/** Answers every lookup with the addresses already checked. */
function pinnedLookup(addresses: string[]): LookupFunction {
  const entries = addresses.map((address) => ({ address, family: isIP(address) }));
  return (_hostname, options, callback) => {
    const [first] = entries;
    if (!first) return callback(new Error('no address'), '', 0);
    if (options.all) return callback(null, entries);
    callback(null, first.address, first.family);
  };
}

const sendOverHttps: SendPost = ({ url, body, contentType, addresses, signal }) =>
  new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method: 'POST',
        signal,
        agent: false,
        lookup: pinnedLookup(addresses),
        headers: { 'content-type': contentType, 'content-length': Buffer.byteLength(body), 'user-agent': 'home-erp-mail' },
      },
      (res) => {
        res.destroy();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('error', reject);
    req.end(body);
  });

export async function postToPublicHttps(
  rawUrl: string,
  body: string,
  contentType: string,
  deps: PublicPostDeps,
): Promise<{ status: number }> {
  const url = new URL(rawUrl);
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') throw new Error('refused: not a plain https address');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const signal = AbortSignal.timeout(deps.timeoutMs);
  const addresses = isIP(host) ? [host] : await (deps.resolve ?? resolveAll)(host);
  if (addresses.length === 0 || addresses.some((address) => isPrivateAddress(address))) throw new Error('refused: not a public address');
  return { status: await (deps.send ?? sendOverHttps)({ url, body, contentType, addresses, signal }) };
}
