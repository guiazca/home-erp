import { describe, expect, it, vi } from 'vitest';
import { runClaimCycle } from '../../domain/claim-cycle';
import type { ClaimPlanItem } from '../../domain/claim-plan';
import type { SteamOfferPage, SteamStorefront } from './steam-claim';
import { createSteamClaimPort, createSteamLibrary } from './steam-claim';

// Synthetic: no real Steam account, page or game is used.
const ACCOUNT = 'manual:synthetic-user';
const KEY = 'steam:900001';

function storefrontWith(page: SteamOfferPage | (() => Promise<SteamOfferPage>), added: 'added' | 'failed' = 'added') {
  const inspect = vi.fn(typeof page === 'function' ? page : () => Promise.resolve(page));
  const addToLibrary = vi.fn(() => Promise.resolve(added));
  const storefront: SteamStorefront = { inspect, addToLibrary };
  return { storefront, inspect, addToLibrary };
}

describe('Steam claim port', () => {
  it('adds a game that is free now and confirms it in the library', async () => {
    const { storefront, addToLibrary } = storefrontWith({ state: 'free', totalCents: 0n, currency: 'EUR' });
    const port = createSteamClaimPort(storefront);
    expect(await port.claim({ offerKey: KEY, accountRef: ACCOUNT })).toEqual({ status: 'CLAIMED' });
    expect(addToLibrary).toHaveBeenCalledWith({ supplierId: '900001', accountRef: ACCOUNT });
  });

  it('never adds a game whose total is not zero', async () => {
    const { storefront, addToLibrary } = storefrontWith({ state: 'free', totalCents: 499n, currency: 'EUR' });
    expect(await createSteamClaimPort(storefront).claim({ offerKey: KEY, accountRef: ACCOUNT })).toEqual({
      status: 'FAILED',
      failure: 'offer-not-free',
    });
    expect(addToLibrary).not.toHaveBeenCalled();
  });

  it('never adds a game that is shown as priced', async () => {
    const { storefront, addToLibrary } = storefrontWith({ state: 'priced', totalCents: 0n, currency: 'EUR' });
    expect(await createSteamClaimPort(storefront).claim({ offerKey: KEY, accountRef: ACCOUNT })).toEqual({
      status: 'FAILED',
      failure: 'offer-not-free',
    });
    expect(addToLibrary).not.toHaveBeenCalled();
  });

  it('reports an owned game and does nothing else', async () => {
    const { storefront, addToLibrary } = storefrontWith({ state: 'owned' });
    expect(await createSteamClaimPort(storefront).claim({ offerKey: KEY, accountRef: ACCOUNT })).toEqual({ status: 'ALREADY_OWNED' });
    expect(addToLibrary).not.toHaveBeenCalled();
  });

  it('stops for the owner when a login is asked, and never types or adds anything', async () => {
    const { storefront, addToLibrary } = storefrontWith({ state: 'login-required' });
    expect(await createSteamClaimPort(storefront).claim({ offerKey: KEY, accountRef: ACCOUNT })).toEqual({
      status: 'FAILED',
      failure: 'session-expired',
    });
    expect(addToLibrary).not.toHaveBeenCalled();
  });

  it('stops for the owner on a human check', async () => {
    const { storefront, addToLibrary } = storefrontWith({ state: 'human-check' });
    expect(await createSteamClaimPort(storefront).claim({ offerKey: KEY, accountRef: ACCOUNT })).toEqual({
      status: 'FAILED',
      failure: 'human-verification-required',
    });
    expect(addToLibrary).not.toHaveBeenCalled();
  });

  it('treats an unknown page as a failure and adds nothing', async () => {
    const { storefront, addToLibrary } = storefrontWith({ state: 'unknown' });
    expect(await createSteamClaimPort(storefront).claim({ offerKey: KEY, accountRef: ACCOUNT })).toEqual({
      status: 'FAILED',
      failure: 'unknown',
    });
    expect(addToLibrary).not.toHaveBeenCalled();
  });

  it('refuses a key that is not a Steam offer, without opening a page', async () => {
    const { storefront, inspect } = storefrontWith({ state: 'free', totalCents: 0n, currency: 'EUR' });
    expect(await createSteamClaimPort(storefront).claim({ offerKey: 'epic:900001', accountRef: ACCOUNT })).toEqual({
      status: 'FAILED',
      failure: 'offer-not-free',
    });
    expect(inspect).not.toHaveBeenCalled();
  });

  it('a claim the library does not confirm is a temporary failure', async () => {
    // The page shows a free game and the add succeeds, but the library read never shows it as owned.
    const storefront = storefrontWith({ state: 'free', totalCents: 0n, currency: 'EUR' }).storefront;
    const port = createSteamClaimPort(storefront);
    const library = createSteamLibrary(storefront);
    const item = { offer: { key: KEY }, eligibility: { status: 'eligible' } } as unknown as ClaimPlanItem;

    const [result] = await runClaimCycle([item], { port, library, accountRef: ACCOUNT });
    expect(result).toMatchObject({ status: 'FAILED', errorCode: 'unverified' });
  });

  it('a library that confirms the game keeps the claim', async () => {
    const storefront = storefrontWith({ state: 'owned' }).storefront;
    const item = { offer: { key: KEY }, eligibility: { status: 'eligible' } } as unknown as ClaimPlanItem;
    const port = createSteamClaimPort(storefrontWith({ state: 'free', totalCents: 0n, currency: 'EUR' }).storefront);
    const [result] = await runClaimCycle([item], { port, library: createSteamLibrary(storefront), accountRef: ACCOUNT });
    expect(result).toMatchObject({ status: 'CLAIMED' });
  });
});
