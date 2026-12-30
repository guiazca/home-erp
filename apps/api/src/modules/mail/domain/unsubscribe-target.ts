/**
 * Safe selection of a List-Unsubscribe target (ADR-0055, subscription cancellation). Pure: it parses
 * the header and chooses a target. It never fetches a URL, never sends a message and never follows
 * a link. Executing the chosen target is a separate, user-confirmed step in a later increment.
 */

export type UnsubscribeEntry =
  | { kind: 'https'; url: string }
  | { kind: 'mailto'; address: string; subject: string | null }
  | { kind: 'rejected'; raw: string; reason: 'insecure-scheme' | 'unsupported-scheme' | 'invalid-url' | 'invalid-address' };

export type UnsubscribeChoice =
  /** `oneClick`: the sender accepts the confirmed request (RFC 8058). Without it, only the person can open the page. */
  | { kind: 'https'; url: string; oneClick: boolean }
  | { kind: 'mailto'; address: string; subject: string | null }
  | { kind: 'none'; reason: 'no-header' | 'no-safe-target' };

/** Upper bound for a link we are willing to store or show; longer values are treated as hostile. */
const MAX_URL_LENGTH = 2000;
const ADDRESS_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const IPV4_PATTERN = /^\d{1,3}(\.\d{1,3}){3}$/;
const PRIVATE_HOST_SUFFIXES = ['.local', '.internal', '.localhost', '.lan'];

const parseMailto = (raw: string): UnsubscribeEntry => {
  const body = raw.slice('mailto:'.length);
  const [address = '', query = ''] = body.split('?', 2);
  if (!ADDRESS_PATTERN.test(address)) {
    return { kind: 'rejected', raw, reason: 'invalid-address' };
  }
  const subject = new URLSearchParams(query).get('subject');
  return { kind: 'mailto', address, subject };
};

const parseEntry = (raw: string): UnsubscribeEntry => {
  const lower = raw.toLowerCase();
  if (lower.startsWith('mailto:')) return parseMailto(raw);
  if (lower.startsWith('http://')) return { kind: 'rejected', raw, reason: 'insecure-scheme' };
  if (!lower.startsWith('https://')) return { kind: 'rejected', raw, reason: 'unsupported-scheme' };
  return { kind: 'https', url: raw };
};

/** Parses the raw header into entries in the order the sender wrote them. */
export const parseListUnsubscribe = (header: string): UnsubscribeEntry[] => {
  const matches = header.match(/<[^>]*>/g) ?? [];
  return matches.map((match) => parseEntry(match.slice(1, -1).trim()));
};

const isSafeHttpsUrl = (url: string): boolean => {
  if (url.length > MAX_URL_LENGTH) return false;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.username !== '' || parsed.password !== '') return false;

  // A trailing dot names the same host ("localhost." is localhost), so it must not hide it from the checks.
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (host === 'localhost' || IPV4_PATTERN.test(host) || host.includes(':')) return false;
  if (!host.includes('.')) return false;
  return !PRIVATE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
};

/**
 * Chooses the target to offer the user. An https target is preferred over mailto. Targets that
 * point to local, private, literal-IP, credential-bearing or oversized URLs are refused.
 */
export const chooseUnsubscribeTarget = (header: string | null, oneClick = false): UnsubscribeChoice => {
  if (header === null || header.trim().length === 0) return { kind: 'none', reason: 'no-header' };

  const entries = parseListUnsubscribe(header);

  const https = entries.find((entry): entry is { kind: 'https'; url: string } => entry.kind === 'https' && isSafeHttpsUrl(entry.url));
  if (https) return { kind: 'https', url: https.url, oneClick };

  const mailto = entries.find((entry): entry is { kind: 'mailto'; address: string; subject: string | null } => entry.kind === 'mailto');
  if (mailto) return { kind: 'mailto', address: mailto.address, subject: mailto.subject };

  return { kind: 'none', reason: 'no-safe-target' };
};
