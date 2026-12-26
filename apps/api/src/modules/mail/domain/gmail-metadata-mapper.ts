import type { MailMessageMetadata } from './mail-classification';

/**
 * Maps a Gmail API message resource (format=metadata or full, gmail.readonly scope; bodies are never returned to the caller) to the metadata the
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
}

export interface GmailMessageResource {
  id: string;
  /** Epoch milliseconds, as Gmail returns it: a decimal string. */
  internalDate: string;
  sizeEstimate: number;
  payload?: {
    headers?: GmailHeader[];
    parts?: GmailMessagePart[];
  };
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

/** Extracts the lower-cased address from "Name <address>" or a bare address. */
const senderAddress = (fromHeader: string | null): string => {
  if (fromHeader === null) {
    return '';
  }
  const raw = /<([^<>]+)>/.exec(fromHeader)?.[1] ?? fromHeader;
  return raw.trim().toLowerCase();
};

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
  const parts = resource.payload?.parts ?? [];
  const attachmentParts = parts.filter((part) => part.filename !== undefined && part.filename.length > 0);
  const unsubscribe = headerValue(headers, 'List-Unsubscribe')?.trim() ?? '';

  return {
    providerMessageId: resource.id,
    sender: senderAddress(headerValue(headers, 'From')),
    subject: headerValue(headers, 'Subject') ?? '',
    receivedAt: new Date(Number(resource.internalDate)),
    sizeBytes: resource.sizeEstimate,
    hasAttachments: attachmentParts.length > 0,
    attachmentBytes: attachmentParts.reduce((total, part) => total + (part.body?.size ?? 0), 0),
    listUnsubscribe: unsubscribe.length > 0 ? unsubscribe : null,
  };
};
