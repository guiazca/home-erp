import { describe, expect, it } from 'vitest';
import { actorTypeOf } from './audit-actor';

describe('actorTypeOf (FIN-16)', () => {
  it('attributes an event to a person when a user acted', () => {
    expect(actorTypeOf('00000000-0000-4000-8000-0000000000a1')).toBe('HUMAN');
  });

  it('attributes an event to the system when no user acted (scheduled jobs, reconciliation)', () => {
    expect(actorTypeOf(undefined)).toBe('SYSTEM');
    expect(actorTypeOf(null)).toBe('SYSTEM');
    expect(actorTypeOf('')).toBe('SYSTEM');
  });
});
