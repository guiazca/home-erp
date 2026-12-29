import type { FetchFailureReason } from './fetcher';

/**
 * Per-store state of ADR-0053 (§4 and §5, §11). The application decides it from the outcome of
 * each read: an access control moves the store to `limitado` and reads stop. The application never
 * reactivates a store on its own and never bypasses a control: only a person asks for a new try.
 */
export type StoreStatus = 'ativo' | 'limitado' | 'desativado';
export type StoreImpediment = 'access-challenge' | 'access-denied';
export type StoreState = { status: StoreStatus; reason: StoreImpediment | null; since: Date | null };

export const STORE_ACTIVE: StoreState = { status: 'ativo', reason: null, since: null };

/** Identity of the store adapter: the host without `www.`, so one store has one state. */
export function storeIdFor(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

/**
 * Only access controls stop a store. Rate limits, timeouts, size and network errors are
 * transient and leave the store active, so one bad moment does not block a whole shop.
 */
export function impedimentFor(reason: FetchFailureReason): StoreImpediment | null {
  if (reason === 'challenge') return 'access-challenge';
  if (reason === 'blocked') return 'access-denied';
  return null;
}

/**
 * The first impediment wins: a later refusal keeps the original reason and date, and a disabled
 * store is never upgraded by an automatic step. Returns the same object when nothing changes.
 */
export function nextStoreState(current: StoreState, impediment: StoreImpediment | null, at: Date): StoreState {
  if (impediment === null || current.status !== 'ativo') return current;
  return { status: 'limitado', reason: impediment, since: at };
}

/**
 * State after a person asks to try the store again. It lifts `limitado` only: a disabled store
 * stays disabled. The next refusal limits the store again.
 */
export function storeStateAfterRetry(current: StoreState): StoreState {
  return current.status === 'limitado' ? STORE_ACTIVE : current;
}

/** Reads are allowed only while the store is active. */
export function canReadStore(state: StoreState): boolean {
  return state.status === 'ativo';
}
