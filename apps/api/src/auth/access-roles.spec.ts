import { describe, expect, it } from 'vitest';
import { ASSIGNABLE_ROLES, canWrite } from './access-roles';

describe('canWrite (ADR-0035)', () => {
  it.each(['OWNER', 'MEMBER'])('lets %s write', (role) => {
    expect(canWrite(role)).toBe(true);
  });
  it.each(['VIEWER', 'ADMIN', '', 'UNKNOWN'])('refuses %j (read only)', (role) => {
    expect(canWrite(role)).toBe(false);
  });
  it('never assigns OWNER or the removed ADMIN role', () => {
    expect([...ASSIGNABLE_ROLES]).toEqual(['MEMBER', 'VIEWER']);
  });
});
