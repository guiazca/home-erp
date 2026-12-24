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
