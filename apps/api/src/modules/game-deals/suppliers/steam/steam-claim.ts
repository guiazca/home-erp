import type { ClaimPort, LibraryPort } from '../../domain/claim-cycle';
import type { ClaimFailure } from '../../domain/claim-retry';
import type { ClaimOutcome } from '../../domain/claim-cycle';

/**
 * Steam claim, behind a port. The browser driver that talks to the store is injected: this file
 * never opens a page, never sees a password, a cookie or a code, and never sends a purchase.
 *
 * Rules, in order, before anything is added to a library:
 * 1. The offer must be a Steam offer (`steam:<appid>`).
 * 2. A game already owned is reported as owned and nothing is done.
 * 3. A page that asks for a login, or a human check, stops the claim for the owner.
 * 4. A page whose total is not zero is refused: the claim never buys anything.
 * 5. Only a page that shows a zero total, with an "add" action, reaches the store.
 * The library is read again afterwards; a claim the library does not confirm is a temporary failure.
 */

export type SteamOfferPage =
  | { state: 'owned' }
  | { state: 'login-required' }
  | { state: 'human-check' }
  | { state: 'free'; totalCents: bigint; currency: string }
  | { state: 'priced'; totalCents: bigint; currency: string }
  | { state: 'unknown' };

/** Driver port. The real implementation (a browser) is not wired yet; see the PR notes. */
export interface SteamStorefront {
  inspect(input: { supplierId: string; accountRef: string }): Promise<SteamOfferPage>;
  addToLibrary(input: { supplierId: string; accountRef: string }): Promise<'added' | 'failed'>;
}

const PREFIX = 'steam:';

function supplierIdOf(offerKey: string): string | null {
  if (!offerKey.startsWith(PREFIX)) return null;
  const id = offerKey.slice(PREFIX.length);
  return /^[1-9][0-9]{0,15}$/.test(id) ? id : null;
}

function failed(failure: ClaimFailure): ClaimOutcome {
  return { status: 'FAILED', failure };
}

export function createSteamClaimPort(storefront: SteamStorefront): ClaimPort {
  return {
    async claim({ offerKey, accountRef }) {
      const supplierId = supplierIdOf(offerKey);
      if (!supplierId) return failed('offer-not-free');

      const page = await storefront.inspect({ supplierId, accountRef });
      switch (page.state) {
        case 'owned':
          return { status: 'ALREADY_OWNED' };
        case 'login-required':
          return failed('session-expired');
        case 'human-check':
          return failed('human-verification-required');
        case 'priced':
          return failed('offer-not-free');
        case 'unknown':
          return failed('unknown');
        case 'free':
          if (page.totalCents !== 0n) return failed('offer-not-free');
          break;
      }

      const added = await storefront.addToLibrary({ supplierId, accountRef });
      return added === 'added' ? { status: 'CLAIMED' } : failed('unknown');
    },
  };
}

/** The library answer comes from the same page reading; only an owned page confirms the game. */
export function createSteamLibrary(storefront: SteamStorefront): LibraryPort {
  return {
    async isOwned({ offerKey, accountRef }) {
      const supplierId = supplierIdOf(offerKey);
      if (!supplierId) return false;
      return (await storefront.inspect({ supplierId, accountRef })).state === 'owned';
    },
  };
}
