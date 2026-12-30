/**
 * Classifies IP literals as private or public. Shared by every module that
 * accepts a user-typed URL, so the rules are written once.
 */

export function ipv4Parts(ip: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((p) => p <= 255) ? parts : null;
}

export function isPrivateIpv4(parts: number[]): boolean {
  const a = parts[0] ?? -1;
  const b = parts[1] ?? -1;
  return (
    a === 0 || // 0.0.0.0/8
    a === 10 || // 10.0.0.0/8
    a === 127 || // loopback
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 192 && b === 0 && parts[2] === 0) || // IETF protocol assignments
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    a >= 224 // multicast and reserved
  );
}

/**
 * Expands an IPv6 literal to its eight 16-bit groups. Returns null when it cannot be
 * read, so the caller can refuse it instead of guessing.
 */
function ipv6Groups(ip: string): number[] | null {
  let text = ip;
  const lastColon = text.lastIndexOf(':');
  const dotted = text.slice(lastColon + 1);
  if (dotted.includes('.')) {
    const v4 = ipv4Parts(dotted);
    if (!v4) return null;
    text = `${text.slice(0, lastColon + 1)}${(v4[0]! * 256 + v4[1]!).toString(16)}:${(v4[2]! * 256 + v4[3]!).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const groups = [...head, ...tail];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  const missing = 8 - groups.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const zeros = new Array<number>(halves.length === 2 ? missing : 0).fill(0);
  return [...head.map((g) => parseInt(g, 16)), ...zeros, ...tail.map((g) => parseInt(g, 16))];
}

/** True for loopback, private, link-local and unspecified addresses, IPv4 or IPv6. */
export function isPrivateAddress(ip: string): boolean {
  const lower = ip.toLowerCase();
  const v4 = ipv4Parts(lower);
  if (v4) return isPrivateIpv4(v4);
  if (!lower.includes(':')) return false;
  const g = ipv6Groups(lower);
  if (!g) return true; // unreadable literal: refuse it
  const head = g.slice(0, 5).every((x) => x === 0);
  const low32 = [Math.floor(g[6]! / 256), g[6]! % 256, Math.floor(g[7]! / 256), g[7]! % 256];
  if (head && g[5] === 0 && g[6] === 0 && g[7] === 0) return true; // :: (unspecified)
  if (head && g[5] === 0 && g[6] === 0 && g[7] === 1) return true; // ::1 (loopback)
  if (head && g[5] === 0) return isPrivateIpv4(low32); // ::a.b.c.d (IPv4-compatible)
  if (head && g[5] === 0xffff) return isPrivateIpv4(low32); // ::ffff:a.b.c.d (IPv4-mapped)
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return isPrivateIpv4(low32); // 64:ff9b::/96 (NAT64)
  }
  return (g[0]! & 0xfe00) === 0xfc00 || (g[0]! & 0xffc0) === 0xfe80 || (g[0]! & 0xff00) === 0xff00; // fc00::/7, fe80::/10, multicast
}
