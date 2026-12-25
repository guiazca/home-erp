import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedContext } from '../auth/auth.service';
import { OAuthService } from './oauth.service';

vi.stubEnv('SESSION_SECRET', 'x'.repeat(40));
vi.stubEnv('DATABASE_URL', 'postgresql://u:p@h:5432/d');

/**
 * Consent (ADR-0051, D-12): the screen names the household the access goes to. The name
 * comes from the owner's session, never from the request, and no other household is read.
 */
const HOUSEHOLD_NAMES: Record<string, string> = {
  'household-a': 'Casa Sintética A',
  'household-b': 'Casa Sintética B',
};

function fakePrisma() {
  return {
    household: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const name = HOUSEHOLD_NAMES[where.id];
        return name === undefined ? null : { name };
      }),
    },
  };
}

function ownerOf(householdId: string): AuthenticatedContext {
  return { userId: 'user-1', householdId, role: 'OWNER', personId: null, sessionId: 'session-1' } as AuthenticatedContext;
}

function serviceWith(prisma: ReturnType<typeof fakePrisma>) {
  const service = new OAuthService(prisma as never);
  vi.spyOn(service, 'validateAuthorization').mockResolvedValue({
    clientId: 'client-1',
    clientName: 'Cliente sintético',
    redirectUri: 'https://claude.ai/api/mcp/auth_callback',
    state: 'estado-sintetico',
    codeChallenge: 'challenge',
    resource: 'https://mcp.example.test/mcp',
    scope: 'home-erp:read',
  } as never);
  return service;
}

describe('OAuth consent names the household (D-12)', () => {
  it('returns the name of the household of the session that will receive the access', async () => {
    const prisma = fakePrisma();
    const described = await serviceWith(prisma).describe({ client_id: 'client-1' }, ownerOf('household-a'));

    expect(described).toEqual({ clientName: 'Cliente sintético', scope: 'home-erp:read', householdName: 'Casa Sintética A' });
  });

  it('reads only the session household, never a household named in the request', async () => {
    const prisma = fakePrisma();
    const described = await serviceWith(prisma).describe(
      { client_id: 'client-1', household_id: 'household-b' } as never,
      ownerOf('household-a'),
    );

    expect(described.householdName).toBe('Casa Sintética A');
    expect(prisma.household.findUnique).toHaveBeenCalledTimes(1);
    expect(prisma.household.findUnique).toHaveBeenCalledWith({ where: { id: 'household-a' }, select: { name: true } });
    expect(JSON.stringify(described)).not.toContain('Casa Sintética B');
  });
});
