import { createHash } from 'node:crypto';
import { HttpException, HttpStatus, Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { newId } from '../shared/id';
import { FAILURE_STORE, NO_PERSISTENCE, type FailureStore } from './failure-store';
import { LoginThrottle } from './login-throttle';

const WINDOW_MS = 10 * 60_000;
/** Failures for one account (or purpose) from one address. */
export const ACCOUNT_LIMIT = 8;
/** Failures from one address, across every account and purpose. */
export const ADDRESS_LIMIT = 30;

export interface Attempt {
  /** The credential was right: forgets this account's failures and uncounts this attempt for the address. */
  succeeded(): Promise<void>;
  /** Nothing was learnt about the credential (an unrelated error): uncounts the attempt. */
  cancelled(): Promise<void>;
}

const hash = (value: string) => createHash('sha256').update(value).digest('hex');

/**
 * The one gate for everything that checks a secret: login, password
 * confirmation and change, invitations and recovery links.
 *
 * `begin` checks both limits and counts the attempt in a single synchronous
 * step, before anything is awaited, so simultaneous requests cannot all pass.
 * It resolves only after the attempt is stored: callers check the secret after
 * that, so a restart cannot forget a guess that was evaluated.
 * An attempt stays counted as a failure unless `succeeded` or `cancelled`.
 * A success never wipes the address count: otherwise holding one valid account
 * would reset the limit on guessing the others.
 *
 * The decision is taken in memory (one instance); the store only brings the
 * counts back after a restart (ADR-0025). Keys are kept as hashes. The address
 * is the one the proxy reports; see ADR-0020 on proxies in front of nginx.
 */
@Injectable()
export class CredentialThrottle implements OnModuleInit {
  private readonly logger = new Logger(CredentialThrottle.name);
  private readonly accounts = new LoginThrottle(ACCOUNT_LIMIT, WINDOW_MS);
  private readonly addresses = new LoginThrottle(ADDRESS_LIMIT, WINDOW_MS);

  constructor(@Inject(FAILURE_STORE) private readonly store: FailureStore = NO_PERSISTENCE) {}

  /** Before the API listens: without the stored counts it must not start. */
  async onModuleInit(): Promise<void> {
    await this.restore();
  }

  async restore(now = Date.now()): Promise<void> {
    for (const row of await this.store.since(new Date(now - WINDOW_MS + 1))) {
      const at = row.failedAt.getTime();
      if (row.accountKey) this.accounts.recordFailure(row.accountKey, at);
      this.addresses.recordFailure(row.addressKey, at);
    }
  }

  async begin(ipAddress: string | undefined, accountKey: string, now = Date.now()): Promise<Attempt> {
    const address = hash(ipAddress ?? 'unknown');
    const key = hash(`${ipAddress ?? 'unknown'}|${accountKey}`);
    const wait = Math.max(this.accounts.blockedFor(key, now), this.addresses.blockedFor(address, now));
    if (wait > 0) {
      throw new HttpException(
        `Demasiadas tentativas falhadas. Tente novamente dentro de ${Math.ceil(wait / 60)} minuto(s).`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.accounts.recordFailure(key, now);
    this.addresses.recordFailure(address, now);
    // Everything above is synchronous; the first await comes only now.
    const id = newId();
    const uncount = () => {
      this.accounts.release(key);
      this.addresses.release(address);
    };
    try {
      await this.store.add({ id, accountKey: key, addressKey: address, failedAt: new Date(now) });
    } catch (error) {
      // Fail closed: the secret is not checked, so there is nothing to count.
      uncount();
      throw error;
    }
    let settled = false;
    const settle = async (memory: () => void, persisted: () => Promise<void>) => {
      if (settled) return;
      settled = true;
      memory();
      try {
        await persisted();
      } catch {
        // The stored count stays stricter than the live one; the request goes on.
        this.logger.warn(JSON.stringify({ msg: 'credential_failure_cleanup_failed' }));
      }
    };
    return {
      succeeded: () => settle(
        () => {
          this.accounts.clear(key);
          this.addresses.release(address);
        },
        async () => {
          await this.store.remove(id);
          await this.store.forgetAccount(key);
        },
      ),
      cancelled: () => settle(uncount, () => this.store.remove(id)),
    };
  }
}
