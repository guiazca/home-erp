import { describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';
import type { PrismaService } from '../prisma/prisma.service';

describe('AuthService.listMembers', () => {
  vi.stubEnv('SESSION_SECRET', 'x'.repeat(40));
  vi.stubEnv('DATABASE_URL', 'postgresql://u:p@h:5432/d');
  it('scopes by household and exposes only name and role', async () => {
    const findMany = vi.fn(() => Promise.resolve([{ id: 'm1', personId: 'p1', role: 'OWNER', user: { displayName: 'Pessoa Exemplo' } }]));
    const service = new AuthService(
      { householdMembership: { findMany } } as unknown as PrismaService,
      {} as never,
      {} as never,
      {} as never,
    );
    const members = await service.listMembers('h1');
    expect(members).toEqual([{ membershipId: 'm1', personId: 'p1', displayName: 'Pessoa Exemplo', role: 'OWNER' }]);
    expect((findMany.mock.calls[0] as unknown as [{ where: { householdId: string } }])[0].where).toEqual({ householdId: 'h1' });
  });
  it('another household sees none of these members, because the query filters by household (senior review, 02 L1-11)', async () => {
    const rows = [{ id: 'm1', householdId: 'h1', personId: 'p1', role: 'OWNER', user: { displayName: 'Pessoa Exemplo' } }];
    const findMany = vi.fn((args: { where: { householdId: string } }) =>
      Promise.resolve(rows.filter((r) => r.householdId === args.where.householdId)),
    );
    const service = new AuthService(
      { householdMembership: { findMany } } as unknown as PrismaService,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(service.listMembers('h2')).resolves.toEqual([]);
    await expect(service.listMembers('h1')).resolves.toHaveLength(1);
  });
});
