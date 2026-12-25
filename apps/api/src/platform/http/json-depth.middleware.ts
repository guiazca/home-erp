import type { NextFunction, Request, Response } from 'express';
import { textOrCode } from '../../shared/error-catalog';

/**
 * Nesting deeper than this is refused before validation. The validation pipe and
 * the transformer recurse over the body: a body nested ~3000 levels overflowed the
 * stack and ended as a 500 (ROB-01). Ordinary bodies nest 3 or 4 levels.
 */
export const MAX_JSON_DEPTH = 32;

/** Iterative: the check itself must not overflow the stack on the input it refuses. */
export function exceedsJsonDepth(value: unknown, max = MAX_JSON_DEPTH): boolean {
  const pending: Array<[unknown, number]> = [[value, 1]];
  while (pending.length > 0) {
    const [item, depth] = pending.pop() as [unknown, number];
    // A binary body has no nesting: walked byte by byte it blocked the event loop (senior review INC-21).
    if (item !== null && typeof item === 'object' && !ArrayBuffer.isView(item)) {
      if (depth > max) return true;
      for (const child of Object.values(item)) pending.push([child, depth + 1]);
    }
  }
  return false;
}

export function rejectExcessiveNesting(req: Request, res: Response, next: NextFunction): void {
  if (!exceedsJsonDepth(req.body)) return next();
  res
    .status(400)
    .type('application/problem+json')
    .json({
      type: 'https://home-erp.local/problems/bad-request',
      title: textOrCode('PROBLEM_TITLE_BAD_REQUEST'),
      status: 400,
      detail: textOrCode('JSON_TOO_DEEP'),
    });
}
