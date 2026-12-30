import { ForbiddenException, HttpException } from '@nestjs/common';
import { canWrite } from '../../platform/auth/access-roles';
import type { AuthenticatedContext } from '../../platform/auth/auth.service';
import { MailAccountsError } from './application/mail-accounts.service';

/** What the three mail controllers share: who is asking, who may write, and the status of each refusal. */

const HTTP_STATUS: Record<string, number> = {
  MAIL_ACCOUNT_NOT_FOUND: 404,
  MAIL_ACCOUNT_FORBIDDEN: 403,
  MAIL_ACCOUNT_NOT_AUTHORIZED: 409,
  MAIL_MESSAGE_NOT_FOUND: 404,
  MAIL_CLEANUP_CONFIRMATION_MISMATCH: 409,
  MAIL_UNSUBSCRIBE_CONFIRMATION_MISMATCH: 409,
  MAIL_UNSUBSCRIBE_NOT_ONE_CLICK: 409,
  MAIL_GMAIL_RECONNECT: 409,
  MAIL_TRASH_RATE_LIMITED: 429,
  MAIL_OAUTH_EXCHANGE_FAILED: 502,
  MAIL_PROVIDER_FAILED: 502,
  MAIL_TRASH_FAILED: 502,
  MAIL_UNSUBSCRIBE_FAILED: 502,
  MAIL_PROVIDER_UNAVAILABLE: 503,
  MAIL_UNSUBSCRIBE_UNAVAILABLE: 503,
};

/** Maps a stable service code to an HTTP status. Unknown codes are client errors. */
export const mailErrorStatus = (code: string): number => HTTP_STATUS[code] ?? 400;

export async function runMail<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof MailAccountsError) throw new HttpException({ messageCode: error.code }, mailErrorStatus(error.code));
    throw error;
  }
}

export function requireMailWrite(auth: AuthenticatedContext): void {
  if (auth.apiReadOnly || !canWrite(auth.role)) throw new ForbiddenException({ messageCode: 'MAIL_ACCOUNT_FORBIDDEN' });
}

export const actorOf = (auth: AuthenticatedContext) => ({
  householdId: auth.householdId,
  role: auth.role,
  personId: auth.personId ?? null,
  userId: auth.userId,
});
