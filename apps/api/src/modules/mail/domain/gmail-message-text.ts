/**
 * Readable text of a Gmail message, read on demand (ADR-0055, amendment of the reading rule). The text
 * is returned to the titular for display only: it is never stored, logged or sent anywhere else. HTML
 * is converted to plain text here and is never rendered as markup by the interface.
 */

export interface GmailPayload {
  mimeType?: string;
  filename?: string;
  body?: { data?: string; size?: number };
  parts?: GmailPayload[];
}

export interface ReadableText {
  text: string;
  truncated: boolean;
}

/** Maximum characters returned to the interface. Longer texts are cut and flagged. */
export const MAX_READABLE_CHARS = 50_000;

const decode = (data: string): string => Buffer.from(data, 'base64url').toString('utf8');

/** Depth-first search for the first part of a given type that carries text data. */
const findPart = (payload: GmailPayload, type: string): string | null => {
  if (payload.mimeType === type && payload.body?.data) return decode(payload.body.data);
  for (const part of payload.parts ?? []) {
    const found = findPart(part, type);
    if (found !== null) return found;
  }
  return null;
};

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Converts HTML to plain text: drops scripts and styles, keeps line breaks, decodes common entities. */
export const htmlToText = (html: string): string =>
  html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
      if (code.startsWith('#x')) return String.fromCodePoint(parseInt(code.slice(2), 16));
      if (code.startsWith('#')) return String.fromCodePoint(parseInt(code.slice(1), 10));
      return ENTITIES[code.toLowerCase()] ?? match;
    })
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export const extractReadableText = (payload: GmailPayload): ReadableText => {
  const plain = findPart(payload, 'text/plain');
  const raw =
    plain ??
    (() => {
      const html = findPart(payload, 'text/html');
      return html === null ? '' : htmlToText(html);
    })();
  const truncated = raw.length > MAX_READABLE_CHARS;
  return { text: truncated ? raw.slice(0, MAX_READABLE_CHARS) : raw, truncated };
};
