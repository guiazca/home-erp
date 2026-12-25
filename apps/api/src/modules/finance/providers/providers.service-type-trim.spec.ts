import { describe, expect, it, vi } from 'vitest';
import { ProvidersService } from './providers.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

// Regression for senior review 01b FIN-53: a service type of spaces only was stored as is, because
// the value was not trimmed before the empty check that turns "" into null.
const HOUSEHOLD = '00000000-0000-4000-8000-00000000000a';

function build() {
  const create = vi.fn((_args: { data: Record<string, unknown> }) => Promise.resolve({ id: 'p1' }));
  const tx = {
    $executeRaw: vi.fn(() => Promise.resolve(0)),
    provider: { findFirst: vi.fn(() => Promise.resolve(null)), create },
    auditEvent: { create: vi.fn(() => Promise.resolve({})) },
  };
  const prisma = { $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)) } as unknown as PrismaService;
  return { service: new ProvidersService(prisma), create };
}

describe('ProvidersService serviceType (senior review 01b FIN-53)', () => {
  it('stores spaces-only as no service type', async () => {
    const { service, create } = build();
    await service.create(HOUSEHOLD, { name: 'Fornecedor', serviceType: '   ' });
    expect(create.mock.calls[0]![0].data.serviceType).toBeNull();
  });

  it('stores the service type trimmed', async () => {
    const { service, create } = build();
    await service.create(HOUSEHOLD, { name: 'Fornecedor', serviceType: '  Energia  ' });
    expect(create.mock.calls[0]![0].data.serviceType).toBe('Energia');
  });
});
