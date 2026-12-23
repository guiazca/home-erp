import type { NextFunction, Request, Response } from 'express';
import { textOrCode } from '../../shared/error-catalog';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection for cookie sessions (invariant I3), on top of SameSite=Lax:
 * a browser request that changes something must come from the ERP's own origin.
 * `Sec-Fetch-Site` is only sent to trustworthy origins, so over plain HTTP the
 * `Origin` header, compared with `Host`, is what protects. Requests with neither
 * header are not made by a browser on someone's behalf (scripts, curl).
 */
export function isForeignRequest(
  method: string,
  headers: { origin?: string; host?: string; 'sec-fetch-site'?: string | string[] },
  allowedOrigins: string[],
): boolean {
  if (SAFE.has(method.toUpperCase())) return false;
  const site = headers['sec-fetch-site'];
  if (site === 'same-origin' || site === 'none') return false;
  const { origin, host } = headers;
  if (origin === undefined) return site !== undefined;
  if (allowedOrigins.includes(origin)) return false;
  if (site === 'cross-site') return true;
  try {
    return new URL(origin).host !== host?.toLowerCase();
  } catch {
    return true; // "null" (sandboxed pages, some redirects) is not this ERP.
  }
}

export function sameOriginGuard(allowedOrigins: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!isForeignRequest(req.method, req.headers, allowedOrigins)) return next();
    res
      .status(403)
      .type('application/problem+json')
      .json({
        type: 'about:blank',
        title: textOrCode('PROBLEM_TITLE_FORBIDDEN'),
        status: 403,
        detail: textOrCode('SAME_ORIGIN_REFUSED'),
      });
  };
}
