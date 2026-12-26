import { describe, expect, it } from 'vitest';
import { canTransition, nextStates } from './job-state';

describe('download job state machine', () => {
  it('allows the normal lifecycle', () => {
    expect(canTransition('queued', 'running')).toBe(true);
    expect(canTransition('running', 'completed')).toBe(true);
  });

  it('allows cancelling while queued or running', () => {
    expect(canTransition('queued', 'cancelled')).toBe(true);
    expect(canTransition('running', 'cancelled')).toBe(true);
  });

  it('allows a failed or cancelled job to be retried by re-queuing it', () => {
    expect(canTransition('failed', 'queued')).toBe(true);
    expect(canTransition('cancelled', 'queued')).toBe(true);
  });

  it('forbids completing a job that never ran', () => {
    expect(canTransition('queued', 'completed')).toBe(false);
  });

  it('forbids leaving a completed job, which is final', () => {
    expect(nextStates('completed')).toEqual([]);
    expect(canTransition('completed', 'queued')).toBe(false);
  });

  it('forbids moving a running job back to queued without failing or cancelling it', () => {
    expect(canTransition('running', 'queued')).toBe(false);
  });
});

describe('download job state machine, full matrix', () => {
  // The allowed pairs are written out here, not read from TRANSITIONS, so that adding or
  // removing a transition in the source fails this test (senior review L04-09).
  const ALLOWED: ReadonlyArray<readonly [string, string]> = [
    ['queued', 'running'],
    ['queued', 'cancelled'],
    ['running', 'completed'],
    ['running', 'failed'],
    ['running', 'cancelled'],
    ['failed', 'queued'],
    ['cancelled', 'queued'],
  ];
  const STATES = ['queued', 'running', 'completed', 'failed', 'cancelled'] as const;

  for (const from of STATES) {
    for (const to of STATES) {
      const expected = ALLOWED.some(([a, b]) => a === from && b === to);
      it(`${from} -> ${to} is ${expected ? 'allowed' : 'forbidden'}`, () => {
        expect(canTransition(from, to)).toBe(expected);
      });
    }
  }

  it('nextStates lists exactly the allowed targets of every state', () => {
    for (const from of STATES) {
      const expected = ALLOWED.filter(([a]) => a === from).map(([, b]) => b);
      expect([...nextStates(from)].sort()).toEqual([...expected].sort());
    }
  });
});
