export type UrlRejection = 'invalid' | 'scheme' | 'credentials' | 'port' | 'host';
export type UrlCheck = { ok: true; url: string } | { ok: false; reason: UrlRejection };

const ALLOWED_PORTS = new Set(['', '80', '443']);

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
    a === 0 || // 0.0.0.0/8
    a === 10 || // 10.0.0.0/8
    a === 127 || // loopback
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) // carrier-grade NAT
  );
}

/** True for loopback, private, link-local and unspecified addresses, IPv4 or IPv6. */
export function isPrivateAddress(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower.startsWith('::ffff:')) {
    const mapped = ipv4Parts(lower.slice(7));
    return mapped ? isPrivateIpv4(mapped) : true;
  }
  const v4 = ipv4Parts(lower);
  if (v4) return isPrivateIpv4(v4);
  if (!lower.includes(':')) return false;
  if (lower === '::' || lower === '::1') return true;
  const first = parseInt(lower.split(':')[0] || '0', 16);
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80; // fc00::/7, fe80::/10
}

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
  if (!host.includes('.') || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, reason: 'host' };
  }
  return { ok: true, url: url.href };
}
