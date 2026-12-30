/**
 * Validates a media URL typed by a user before any request is made.
 * Only plain http(s) on default ports, without credentials, on a host of an
 * enabled provider, and never a loopback, private or link-local address.
 * Provider availability is a configuration decision, not a code default.
 */

import { ipv4Parts, isPrivateAddress, isPrivateIpv4 } from '../../../shared/ip-address';

export type SourceProvider = 'youtube' | 'instagram';

export type SourceRejection = 'invalid' | 'scheme' | 'credentials' | 'port' | 'private-host' | 'provider-disabled';

export type SourceCheck = { ok: true; provider: SourceProvider; url: string } | { ok: false; reason: SourceRejection };

/** Default ports only. WHATWG URL drops the default, so https keeps '' and http keeps '' or '80'. */
function portAllowed(protocol: string, port: string): boolean {
  return protocol === 'https:' ? port === '' : port === '' || port === '80';
}

const PROVIDER_HOSTS: Record<SourceProvider, readonly string[]> = {
  youtube: ['youtube.com', 'youtu.be'],
  instagram: ['instagram.com', 'instagr.am'],
};

function isPrivateLiteral(host: string): boolean {
  const v4 = ipv4Parts(host);
  if (v4) return isPrivateIpv4(v4);
  if (!host.includes(':')) return host === 'localhost' || host.endsWith('.localhost');
  // Any IPv6 literal goes through the same rules as the price fetcher, IPv4-mapped included.
  return isPrivateAddress(host);
}

function providerOf(host: string, enabled: ReadonlySet<SourceProvider>): SourceProvider | null {
  for (const provider of Object.keys(PROVIDER_HOSTS) as SourceProvider[]) {
    if (!enabled.has(provider)) continue;
    const hosts = PROVIDER_HOSTS[provider];
    if (hosts.some((h) => host === h || host.endsWith(`.${h}`))) return provider;
  }
  return null;
}

const VIDEO_ID = /^[\w-]+$/;

/**
 * One address for each YouTube video, so that a short link, a shared link with extra parameters and the
 * full address count as the same request. An address without a video in it is returned as it came.
 */
function canonicalUrl(url: URL, host: string, provider: SourceProvider): string {
  if (provider !== 'youtube') return url.toString();
  const [first, second] = url.pathname.split('/').filter(Boolean);
  let id: string | null | undefined = null;
  if (host === 'youtu.be') id = first;
  else if (first === 'watch') id = url.searchParams.get('v');
  else if (first === 'shorts' || first === 'live' || first === 'embed') id = second;
  return id && VIDEO_ID.test(id) ? `https://www.youtube.com/watch?v=${id}` : url.toString();
}

export function validateSourceUrl(raw: string, enabled: ReadonlySet<SourceProvider>): SourceCheck {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, reason: 'scheme' };
  if (url.username !== '' || url.password !== '') return { ok: false, reason: 'credentials' };
  if (!portAllowed(url.protocol, url.port)) return { ok: false, reason: 'port' };

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (isPrivateLiteral(host)) return { ok: false, reason: 'private-host' };

  const provider = providerOf(host, enabled);
  if (!provider) return { ok: false, reason: 'provider-disabled' };

  return { ok: true, provider, url: canonicalUrl(url, host, provider) };
}
