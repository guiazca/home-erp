import { describe, expect, it } from 'vitest';
import { STORE_ACTIVE, canReadStore, impedimentFor, nextStoreState, storeIdFor } from './store-adapter';

const AT = new Date('2026-12-29T06:00:00Z');
const LATER = new Date('2026-12-30T06:00:00Z');

describe('storeIdFor (one adapter identity per public host)', () => {
  it.each([
    ['https://www.Example.com/produto/1', 'example.com'],
    ['https://loja.example.pt/x', 'loja.example.pt'],
    ['http://WWW.shop.test/', 'shop.test'],
  ])('maps %s to %s', (url, expected) => {
    expect(storeIdFor(url)).toBe(expected);
  });

  it('returns null for a value that is not a URL', () => {
    expect(storeIdFor('not a url')).toBeNull();
  });
});

describe('impedimentFor (only access controls stop a store, transient errors do not)', () => {
  it('reports a challenge as an access challenge', () => {
    expect(impedimentFor('challenge')).toBe('access-challenge');
  });

  it('reports a 401 or 403 refusal as an access denial', () => {
    expect(impedimentFor('blocked')).toBe('access-denied');
  });

  it.each(['rate-limited', 'timeout', 'network', 'dns', 'too-large', 'redirects', 'http-status', 'invalid'] as const)(
    'does not change the store for %s',
    (reason) => {
      expect(impedimentFor(reason)).toBeNull();
    },
  );
});

describe('nextStoreState (automatic state, only ever more restrictive)', () => {
  it('keeps an active store active when there is no impediment', () => {
    expect(nextStoreState(STORE_ACTIVE, null, AT)).toEqual(STORE_ACTIVE);
  });

  it('limits an active store on the first access challenge, recording reason and date', () => {
    expect(nextStoreState(STORE_ACTIVE, 'access-challenge', AT)).toEqual({
      status: 'limitado',
      reason: 'access-challenge',
      since: AT,
    });
  });

  it('keeps the first reason and date when a limited store is refused again', () => {
    const limited = nextStoreState(STORE_ACTIVE, 'access-challenge', AT);
    expect(nextStoreState(limited, 'access-denied', LATER)).toEqual(limited);
  });

  it('never reactivates a store on its own, even when a later read succeeds', () => {
    const limited = nextStoreState(STORE_ACTIVE, 'access-denied', AT);
    expect(nextStoreState(limited, null, LATER)).toEqual(limited);
  });

  it('never upgrades a disabled store', () => {
    const disabled = { status: 'desativado' as const, reason: 'access-denied' as const, since: AT };
    expect(nextStoreState(disabled, 'access-challenge', LATER)).toEqual(disabled);
  });
});

describe('canReadStore (reads only while the store is active)', () => {
  it('allows reads for an active store', () => {
    expect(canReadStore(STORE_ACTIVE)).toBe(true);
  });

  it('blocks reads for a limited or disabled store', () => {
    expect(canReadStore({ status: 'limitado', reason: 'access-challenge', since: AT })).toBe(false);
    expect(canReadStore({ status: 'desativado', reason: 'access-denied', since: AT })).toBe(false);
  });
});
