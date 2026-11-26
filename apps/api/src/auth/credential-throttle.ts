import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { LoginThrottle } from './login-throttle';

const WINDOW_MS = 10 * 60_000;
/** Failures for one account (or purpose) from one address. */
export const ACCOUNT_LIMIT = 8;
/** Failures from one address, across every account and purpose. */
export const ADDRESS_LIMIT = 30;

export interface Attempt {
  /** The credential was right: forgets this account's failures and uncounts this attempt for the address. */
  succeeded(): void;
  /** Nothing was learnt about the credential (an unrelated error): uncounts the attempt. */
  cancelled(): void;
}

/**
 * The one gate for everything that checks a secret: login, password
 * confirmation and change, invitations and recovery links.
 *
 * `begin` checks both limits and counts the attempt in a single synchronous
 * step, before anything is awaited, so simultaneous requests cannot all pass.
 * An attempt stays counted as a failure unless `succeeded` or `cancelled`.
 * A success never wipes the address count: otherwise holding one valid account
 * would reset the limit on guessing the others.
 *
 * Counts live in memory (one instance) and are lost on restart. The address is
 * the one the proxy reports; see ADR-0020 on proxies in front of nginx.
 */
@Injectable()
export class CredentialThrottle {
  private readonly accounts = new LoginThrottle(ACCOUNT_LIMIT, WINDOW_MS);
  private readonly addresses = new LoginThrottle(ADDRESS_LIMIT, WINDOW_MS);

  begin(ipAddress: string | undefined, accountKey: string, now = Date.now()): Attempt {
    const address = ipAddress ?? 'unknown';
    const key = `${address}|${accountKey}`;
    const wait = Math.max(this.accounts.blockedFor(key, now), this.addresses.blockedFor(address, now));
    if (wait > 0) {
      throw new HttpException(
        `Demasiadas tentativas falhadas. Tente novamente dentro de ${Math.ceil(wait / 60)} minuto(s).`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.accounts.recordFailure(key, now);
    this.addresses.recordFailure(address, now);
    let settled = false;
    const settle = (action: () => void) => {
      if (settled) return;
      settled = true;
      action();
    };
    return {
      succeeded: () => settle(() => {
        this.accounts.clear(key);
        this.addresses.release(address);
      }),
      cancelled: () => settle(() => {
        this.accounts.release(key);
        this.addresses.release(address);
      }),
    };
  }
}
