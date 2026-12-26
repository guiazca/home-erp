import { describe, expect, it } from 'vitest';
import { runClaimCycle, type ClaimOutcome, type ClaimPort } from './claim-cycle';
import type { ClaimPlanItem } from './claim-plan';
import type { FreeOffer } from './free-offer';

const offer = (id: string): FreeOffer => ({
  key: `epic:${id}`,
  supplier: 'epic',
  supplierId: id,
  title: `Synthetic ${id}`,
  url: `https://store.example.test/p/${id}`,
  kind: 'permanent',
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
});
