/**
 * Safe selection of a List-Unsubscribe target (ADR-0055, subscription cancellation). Pure: it parses
 * the header and chooses a target. It never fetches a URL, never sends a message and never follows
 * a link. Executing the chosen target is a separate, user-confirmed step in a later increment.
 */

export type UnsubscribeEntry =
  | { kind: 'https'; url: string }
  | MailtoTarget
  | { kind: 'rejected'; raw: string; reason: 'insecure-scheme' | 'unsupported-scheme' | 'invalid-url' | 'invalid-address' };

/** One message to one address. `subject` and `body` are what the sender asked for; null when it asked for nothing. */
export interface MailtoTarget {
  kind: 'mailto';
  address: string;
  subject: string | null;
  body: string | null;
}

export type UnsubscribeChoice =
  /** `oneClick`: the sender accepts the confirmed request (RFC 8058). Without it, only the person can open the page. */
  | { kind: 'https'; url: string; oneClick: boolean }
  /** `pageUrl`: a page the sender also offers, for the person to open if the message cannot be sent. */
  | (MailtoTarget & { pageUrl: string | null })
  | { kind: 'none'; reason: 'no-header' | 'no-safe-target' };

/** Upper bound for a link we are willing to store or show; longer values are treated as hostile. */
const MAX_URL_LENGTH = 2000;
/** One plain ASCII address. Commas, quotes and control characters are out, so it can never name a second recipient or header. */
const ADDRESS_PATTERN = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const MAX_ADDRESS_LENGTH = 254;
/** The person reads both before confirming. A longer value is refused: a cut token would cancel nothing. */
const MAX_SUBJECT_LENGTH = 500;
const MAX_BODY_LENGTH = 2000;
const IPV4_PATTERN = /^\d{1,3}(\.\d{1,3}){3}$/;
const PRIVATE_HOST_SUFFIXES = ['.local', '.internal', '.localhost', '.lan'];

const parseMailto = (raw: string): UnsubscribeEntry => {
  const rest = raw.slice('mailto:'.length);
  const mark = rest.indexOf('?');
  const fields = new Map<string, string>();
  let address: string;
  try {
    address = decodeURIComponent(mark === -1 ? rest : rest.slice(0, mark));
    // Not URLSearchParams: in a mailto a plus sign is a plus sign, not a space (RFC 6068), and tokens carry them.
    for (const pair of mark === -1 ? [] : rest.slice(mark + 1).split('&')) {
      const equals = pair.indexOf('=');
      if (equals === -1) continue;
      const name = decodeURIComponent(pair.slice(0, equals)).toLowerCase();
      if (!fields.has(name)) fields.set(name, decodeURIComponent(pair.slice(equals + 1)));
    }
  } catch {
    return { kind: 'rejected', raw, reason: 'invalid-url' };
  }
  if (address.length > MAX_ADDRESS_LENGTH || !ADDRESS_PATTERN.test(address)) {
    return { kind: 'rejected', raw, reason: 'invalid-address' };
  }
  // Only these two fields are honoured. Others, such as cc and bcc, would write to people the user never saw.
  // A line break in the subject would start another header, so control characters become spaces.
  const subject = (fields.get('subject') ?? '').replace(/\p{Cc}+/gu, ' ').trim();
  const body = fields.get('body')?.replaceAll('\0', '').trim() ?? '';
  if (subject.length > MAX_SUBJECT_LENGTH || body.length > MAX_BODY_LENGTH) {
    return { kind: 'rejected', raw, reason: 'invalid-url' };
  }
  return { kind: 'mailto', address, subject: subject || null, body: body || null };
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
 * Chooses the target to offer the user: the one-click link, then the message, then the page that only
 * the person can open. The first two are requests the application makes itself. Targets that
 * point to local, private, literal-IP, credential-bearing or oversized URLs are refused.
 */
export const chooseUnsubscribeTarget = (header: string | null, oneClick = false): UnsubscribeChoice => {
  if (header === null || header.trim().length === 0) return { kind: 'none', reason: 'no-header' };

  const entries = parseListUnsubscribe(header);

  const https = entries.find((entry): entry is { kind: 'https'; url: string } => entry.kind === 'https' && isSafeHttpsUrl(entry.url));
  if (https && oneClick) return { kind: 'https', url: https.url, oneClick };

  const mailto = entries.find((entry): entry is MailtoTarget => entry.kind === 'mailto');
  if (mailto) return { ...mailto, pageUrl: https?.url ?? null };

  if (https) return { kind: 'https', url: https.url, oneClick };

  return { kind: 'none', reason: 'no-safe-target' };
};
