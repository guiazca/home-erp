import { decodeEntities, scanHtml } from '../../../shared/html';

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

/** Larger bodies are cut before conversion: only the first MAX_READABLE_CHARS are ever shown. */
const MAX_HTML_CHARS = 2_000_000;

const LINE_BREAK_AFTER = /^(p|div|li|tr|h[1-6])$/;

/** Converts HTML to plain text: drops scripts and styles, keeps line breaks, decodes character references. */
export const htmlToText = (html: string): string => {
  const pieces: string[] = [];
  for (const token of scanHtml(html.slice(0, MAX_HTML_CHARS))) {
    if (token.type === 'text') pieces.push(token.text);
    else if (token.type === 'tag' && (token.name === 'br' || (token.closing && LINE_BREAK_AFTER.test(token.name)))) pieces.push('\n');
  }
  return decodeEntities(pieces.join(''))
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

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
