import { describe, expect, it } from 'vitest';
import { runClaimCycle, type ClaimOutcome, type ClaimPort, type LibraryPort } from './claim-cycle';
import type { ClaimPlanItem } from './claim-plan';
import type { FreeOffer } from './free-offer';

const offer = (id: string): FreeOffer => ({
  key: `epic:${id}`,
  supplier: 'epic',
  supplierId: id,
  title: `Synthetic ${id}`,
  url: `https://store.example.test/p/${id}`,
  kind: 'permanent',
  currency: 'EUR',
  startsAt: null,
  endsAt: null,
});

const eligible = (id: string): ClaimPlanItem => ({ offer: offer(id), eligibility: { status: 'eligible' } });
const blocked = (id: string): ClaimPlanItem => ({
  offer: offer(id),
  eligibility: { status: 'blocked', reason: 'already-owned' },
});

/** Fake port: returns scripted outcomes per offer key and records every call. */
function fakePort(script: Record<string, ClaimOutcome>) {
  const calls: string[] = [];
  const port: ClaimPort = {
    claim(input) {
      calls.push(input.offerKey);
      return Promise.resolve(script[input.offerKey] ?? { status: 'CLAIMED' });
    },
  };
  return { port, calls };
}

const ACCOUNT = 'account-ref-1';

describe('runClaimCycle', () => {
  it('never calls the port for a blocked offer', async () => {
    const { port, calls } = fakePort({});

    const results = await runClaimCycle([blocked('a')], { port, accountRef: ACCOUNT });

    expect(calls).toEqual([]);
    expect(results).toEqual([]);
  });

  it('claims each eligible offer once, in order', async () => {
    const { port, calls } = fakePort({});

    const results = await runClaimCycle([eligible('a'), blocked('b'), eligible('c')], { port, accountRef: ACCOUNT });

    expect(calls).toEqual(['epic:a', 'epic:c']);
    expect(results.map((r) => [r.offerKey, r.status])).toEqual([
      ['epic:a', 'CLAIMED'],
      ['epic:c', 'CLAIMED'],
    ]);
  });

  it('records an already-owned answer from the supplier without retrying', async () => {
    const { port } = fakePort({ 'epic:a': { status: 'ALREADY_OWNED' } });

    const [result] = await runClaimCycle([eligible('a')], { port, accountRef: ACCOUNT });

    expect(result).toMatchObject({ status: 'ALREADY_OWNED', retry: null });
  });

  it('schedules a retry for a temporary failure and keeps the attempt number', async () => {
    const { port } = fakePort({ 'epic:a': { status: 'FAILED', failure: 'network' } });

    const [result] = await runClaimCycle([eligible('a')], { port, accountRef: ACCOUNT, attempt: 1 });

    expect(result).toMatchObject({
      status: 'FAILED',
      errorCode: 'network',
      attemptNumber: 1,
      retry: { action: 'retry', delayMs: 60_000 },
    });
  });

  it('asks the owner when the session has expired, without retrying', async () => {
    const { port } = fakePort({ 'epic:a': { status: 'FAILED', failure: 'session-expired' } });

    const [result] = await runClaimCycle([eligible('a')], { port, accountRef: ACCOUNT, attempt: 1 });

    expect(result).toMatchObject({
      status: 'NEEDS_INTERVENTION',
      errorCode: 'session-expired',
      retry: { action: 'needs-user-intervention', reason: 'session-expired' },
    });
  });

  it('stops after a failure that is not retryable', async () => {
    const { port } = fakePort({ 'epic:a': { status: 'FAILED', failure: 'offer-not-free' } });

    const [result] = await runClaimCycle([eligible('a')], { port, accountRef: ACCOUNT, attempt: 1 });

    expect(result).toMatchObject({ status: 'FAILED', retry: { action: 'give-up' } });
  });

  it('isolates one failing offer from the rest of the cycle', async () => {
    const { port, calls } = fakePort({
      'epic:a': { status: 'FAILED', failure: 'server-error' },
      'epic:b': { status: 'CLAIMED' },
    });

    const results = await runClaimCycle([eligible('a'), eligible('b')], { port, accountRef: ACCOUNT, attempt: 1 });

    expect(calls).toEqual(['epic:a', 'epic:b']);
    expect(results.map((r) => r.status)).toEqual(['FAILED', 'CLAIMED']);
  });

  it('turns a port that throws into a failed attempt with a short code, not a message', async () => {
    const port: ClaimPort = {
      claim() {
        throw new Error('Set-Cookie: session=secret-value');
      },
    };

    const [result] = await runClaimCycle([eligible('a')], { port, accountRef: ACCOUNT, attempt: 1 });

    expect(result).toMatchObject({ status: 'FAILED', errorCode: 'unknown' });
    expect(JSON.stringify(result)).not.toContain('secret-value');
  });

  describe('ownership verification after a claim', () => {
    /** Fake library: answers per offer key; a missing key means not owned. */
    function fakeLibrary(owned: Record<string, boolean | 'throw'>) {
      const calls: string[] = [];
      const library: LibraryPort = {
        isOwned(input) {
          calls.push(input.offerKey);
          const answer = owned[input.offerKey] ?? false;
          if (answer === 'throw') return Promise.reject(new Error('library unreachable'));
          return Promise.resolve(answer);
        },
      };
      return { library, calls };
    }

    it('keeps CLAIMED only when the library confirms the game is owned', async () => {
      const { port } = fakePort({ 'epic:a': { status: 'CLAIMED' } });
      const { library, calls } = fakeLibrary({ 'epic:a': true });

      const [result] = await runClaimCycle([eligible('a')], { port, library, accountRef: ACCOUNT, attempt: 1 });

      expect(calls).toEqual(['epic:a']);
      expect(result).toMatchObject({ status: 'CLAIMED', errorCode: null, retry: null });
    });

    it('does not report CLAIMED when the library does not show the game, and retries it', async () => {
      const { port } = fakePort({ 'epic:a': { status: 'CLAIMED' } });
      const { library } = fakeLibrary({ 'epic:a': false });

      const [result] = await runClaimCycle([eligible('a')], { port, library, accountRef: ACCOUNT, attempt: 1 });

      expect(result).toMatchObject({ status: 'FAILED', errorCode: 'unverified', retry: { action: 'retry' } });
    });

    it('treats a library that cannot be reached as unverified, without leaking its message', async () => {
      const { port } = fakePort({ 'epic:a': { status: 'CLAIMED' } });
      const { library } = fakeLibrary({ 'epic:a': 'throw' });

      const [result] = await runClaimCycle([eligible('a')], { port, library, accountRef: ACCOUNT, attempt: 1 });

      expect(result).toMatchObject({ status: 'FAILED', errorCode: 'unverified' });
      expect(JSON.stringify(result)).not.toContain('unreachable');
    });

    it('does not check the library when the supplier said the game was already owned', async () => {
      const { port } = fakePort({ 'epic:a': { status: 'ALREADY_OWNED' } });
      const { library, calls } = fakeLibrary({});

      const [result] = await runClaimCycle([eligible('a')], { port, library, accountRef: ACCOUNT, attempt: 1 });

      expect(calls).toEqual([]);
      expect(result).toMatchObject({ status: 'ALREADY_OWNED' });
    });

    it('keeps the old behaviour when no library port is given', async () => {
      const { port } = fakePort({ 'epic:a': { status: 'CLAIMED' } });

      const [result] = await runClaimCycle([eligible('a')], { port, accountRef: ACCOUNT, attempt: 1 });

      expect(result).toMatchObject({ status: 'CLAIMED' });
    });
  });
});
