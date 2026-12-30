import type { MailMessageMetadata } from './mail-classification';

/**
 * Maps a Gmail API message resource (format=metadata or full, gmail.modify scope; bodies are never returned to the caller) to the metadata the
 * application keeps (ADR-0055, points 2 and 6). Pure: no I/O, no HTTP client, no body handling.
 * Only headers and part sizes are read; message bodies are never stored.
 */

export interface GmailHeader {
  name: string;
  value: string;
}

export interface GmailMessagePart {
  filename?: string;
  body?: { size?: number };
  parts?: GmailMessagePart[];
}

export interface GmailMessageResource {
  id: string;
  labelIds?: string[];
  /** Epoch milliseconds, as Gmail returns it: a decimal string. */
  internalDate: string;
  sizeEstimate: number;
  payload?: GmailMessagePart & { headers?: GmailHeader[] };
}

export class GmailMetadataMappingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GmailMetadataMappingError';
  }
}

const headerValue = (headers: GmailHeader[], name: string): string | null => {
  const wanted = name.toLowerCase();
  const found = headers.find((header) => header.name.toLowerCase() === wanted);
  return found ? found.value : null;
};

/**
 * Lower-cased address of the first mailbox of a From header. Quoted names and comments are skipped:
 * `"x <a@banco.pt>" <spam@evil.com>` is a message from spam@evil.com, whatever its name says.
 */
const senderAddress = (fromHeader: string | null): string => {
  if (fromHeader === null) return '';
  let bare = '';
  let angle: string | null = null;
  let quoted = false;
  let depth = 0;
  const append = (text: string): void => {
    if (angle === null) bare += text;
    else angle += text;
  };
  for (let i = 0; i < fromHeader.length; i++) {
    const c = fromHeader[i]!;
    if (c === '\\' && (quoted || depth > 0)) {
      const escaped = fromHeader[++i] ?? '';
      if (quoted) append(escaped);
    } else if (quoted) {
      append(c);
      if (c === '"') quoted = false;
    } else if (depth > 0 || c === '(') {
      depth += c === '(' ? 1 : c === ')' ? -1 : 0;
    } else if (c === '"') {
      quoted = true;
      append(c);
    } else if (c === '<') {
      angle = '';
    } else if (c === '>' && angle !== null) {
      break;
    } else if (c === ',' && angle === null && bare.includes('@')) {
      break;
    } else {
      append(c);
    }
  }
  return (angle ?? bare).trim().toLowerCase();
};

/** The message itself may be a single attachment, and parts may hold parts. */
const allParts = (part: GmailMessagePart): GmailMessagePart[] => [part, ...(part.parts ?? []).flatMap(allParts)];

/** ADR-0055, point 6: the subject is stored truncated. PostgreSQL text cannot hold NUL. */
const MAX_SUBJECT = 200;
const MAX_SENDER = 320;
/** A longer header is not a link anyone can follow; the unsubscribe rules refuse long URLs anyway. */
const MAX_LIST_UNSUBSCRIBE = 4000;
const clean = (value: string, max: number): string => Array.from(value.replaceAll('\0', '')).slice(0, max).join('');

export const mapGmailMessageMetadata = (resource: GmailMessageResource): MailMessageMetadata => {
  if (resource.id.trim().length === 0) {
    throw new GmailMetadataMappingError('Gmail message id is empty');
  }
  if (!/^\d+$/.test(resource.internalDate)) {
    throw new GmailMetadataMappingError('Gmail internalDate must be epoch milliseconds');
  }
  if (!Number.isInteger(resource.sizeEstimate) || resource.sizeEstimate < 0) {
    throw new GmailMetadataMappingError('Gmail sizeEstimate must be a non-negative integer');
  }

  const headers = resource.payload?.headers ?? [];
  const attachmentParts = allParts(resource.payload ?? {}).filter((part) => part.filename !== undefined && part.filename.length > 0);
  const unsubscribe = headerValue(headers, 'List-Unsubscribe')?.replaceAll('\0', '').trim() ?? '';

  return {
    providerMessageId: resource.id,
    sender: clean(senderAddress(headerValue(headers, 'From')), MAX_SENDER),
    subject: clean(headerValue(headers, 'Subject') ?? '', MAX_SUBJECT),
    receivedAt: new Date(Number(resource.internalDate)),
    sizeBytes: resource.sizeEstimate,
    hasAttachments: attachmentParts.length > 0,
    attachmentBytes: attachmentParts.reduce((total, part) => total + (part.body?.size ?? 0), 0),
    listUnsubscribePost: /^\s*list-unsubscribe\s*=\s*one-click\s*$/i.test(headerValue(headers, 'List-Unsubscribe-Post') ?? ''),
    listUnsubscribe: unsubscribe.length > 0 && unsubscribe.length <= MAX_LIST_UNSUBSCRIBE ? unsubscribe : null,
  };
};
