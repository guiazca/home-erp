import type { Response } from 'express';
import { SESSION_COOKIE } from './session.guard';

export function setSessionCookie(res: Response, token: string, config: { cookieSecure: boolean; sessionMaxAgeMs: number }): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: config.sessionMaxAgeMs,
  });
}
