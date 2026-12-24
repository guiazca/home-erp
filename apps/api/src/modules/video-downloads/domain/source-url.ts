/**
 * Validates a media URL typed by a user before any request is made.
 * Only plain http(s) on default ports, without credentials, on a host of an
 * enabled provider, and never a loopback, private or link-local address.
 * Provider availability is a configuration decision, not a code default.
 */

export type SourceProvider = 'youtube';

export type SourceRejection = 'invalid' | 'scheme' | 'credentials' | 'port' | 'private-host' | 'provider-disabled';

export type SourceCheck = { ok: true; provider: SourceProvider; url: string } | { ok: false; reason: SourceRejection };

const ALLOWED_PORTS = new Set(['', '80', '443']);

const PROVIDER_HOSTS: Record<SourceProvider, readonly string[]> = {
  youtube: ['youtube.com', 'youtu.be'],
};

function ipv4Parts(ip: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((p) => p <= 255) ? parts : null;
}

function isPrivateIpv4(parts: number[]): boolean {
  const a = parts[0] ?? -1;
  const b = parts[1] ?? -1;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function isPrivateLiteral(host: string): boolean {
  const v4 = ipv4Parts(host);
  if (v4) return isPrivateIpv4(v4);
  if (!host.includes(':')) return host === 'localhost' || host.endsWith('.localhost');
  if (host === '::' || host === '::1') return true;
  const first = parseInt(host.split(':')[0] || '0', 16);
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80;
}

function providerOf(host: string, enabled: ReadonlySet<SourceProvider>): SourceProvider | null {
  for (const provider of Object.keys(PROVIDER_HOSTS) as SourceProvider[]) {
    if (!enabled.has(provider)) continue;
    const hosts = PROVIDER_HOSTS[provider];
    if (hosts.some((h) => host === h || host.endsWith(`.${h}`))) return provider;
  }
  return null;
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
  if (!ALLOWED_PORTS.has(url.port)) return { ok: false, reason: 'port' };

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (isPrivateLiteral(host)) return { ok: false, reason: 'private-host' };

  const provider = providerOf(host, enabled);
  if (!provider) return { ok: false, reason: 'provider-disabled' };

  return { ok: true, provider, url: url.toString() };
}
