import type { NextFunction, Request, Response } from 'express';
import { textOrCode } from '../../shared/error-catalog';

/**
 * PostgreSQL cannot store a NUL byte in text, so one anywhere in a request ended
 * as a 500 (QA-001 SEC-002). It is refused here, once, for every route.
 *
 * Imports are left as they were: their file contents belong to the import
 * pipeline, which is changed separately.
 */
const EXEMPT = /^\/api\/v1\/finance\/imports(\/|$)/i;

/** A NUL byte, or half of a UTF-16 surrogate pair: neither can be stored as text. */
// eslint-disable-next-line no-control-regex
const UNSTORABLE = /\u0000|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** Iterative: a deeply nested body must not overflow the stack. */
export function hasNulByte(value: unknown): boolean {
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const item = pending.pop();
    if (typeof item === 'string') {
      if (UNSTORABLE.test(item)) return true;
    } else if (item !== null && typeof item === 'object' && !ArrayBuffer.isView(item)) {
      // A binary body (an attachment) is not text: walked entry by entry, 10 MiB held the event
      // loop and the memory before any authentication (senior review INC-21).
      for (const [key, child] of Object.entries(item)) pending.push(key, child);
    }
  }
  return false;
}

export function rejectNulBytes(req: Request, res: Response, next: NextFunction): void {
  const [path = ''] = req.originalUrl.split('?');
  if (EXEMPT.test(path)) return next();
  if (!/%00/.test(req.originalUrl) && !hasNulByte(req.body) && !hasNulByte(req.query)) return next();
  res
    .status(400)
    .type('application/problem+json')
    .json({
      type: 'https://home-erp.local/problems/bad-request',
      title: textOrCode('PROBLEM_TITLE_BAD_REQUEST'),
      status: 400,
      detail: textOrCode('NUL_BYTE_REFUSED'),
    });
}
