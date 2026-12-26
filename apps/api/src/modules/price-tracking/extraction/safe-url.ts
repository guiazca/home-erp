import { ipv4Parts, isPrivateAddress } from '../../../shared/ip-address';

export { isPrivateAddress };

const ALLOWED_PORTS = new Set(['', '80', '443']);

export type UrlRejection = 'invalid' | 'scheme' | 'credentials' | 'port' | 'host';
export type UrlCheck = { ok: true; url: string } | { ok: false; reason: UrlRejection };

/**
 * Checks a URL typed by a user before any request is made. Only plain http(s) on the
 * default ports, without credentials, pointing to a public name or a public address.
 * DNS results are checked again by the fetcher, because a name can resolve privately.
 */
export function validateTargetUrl(raw: string): UrlCheck {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, reason: 'scheme' };
  if (url.username !== '' || url.password !== '') return { ok: false, reason: 'credentials' };
  if (!ALLOWED_PORTS.has(url.port)) return { ok: false, reason: 'port' };

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isLiteral = host.includes(':') || ipv4Parts(host) !== null;
  if (isLiteral) {
    return isPrivateAddress(host) ? { ok: false, reason: 'host' } : { ok: true, url: url.href };
  }
  // A trailing dot names the same host, so it is checked without that dot.
  const name = host.replace(/\.$/, '');
  if (!name.includes('.') || name === 'localhost' || name.endsWith('.localhost') || name.endsWith('.local') || name.endsWith('.internal')) {
    return { ok: false, reason: 'host' };
  }
  return { ok: true, url: url.href };
}
