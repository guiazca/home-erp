/** Contract document link against real PostgreSQL (issue #276). Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';

const { prisma } = connect();
const contracts = new ContractsService(prisma);
const providers = new ProvidersService(prisma);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('contract document link', () => {
  it('stores, reads back, changes and clears the link; household B never sees it', async () => {
    const A = await makeHousehold(prisma, 'DOC-URL-A');
    const B = await makeHousehold(prisma, 'DOC-URL-B');
    const providerId = (await providers.create(A.householdId, { name: 'Fornecedor Ficticio' })).id;
    const id = (
      await contracts.create(A.householdId, {
        providerId,
        name: 'Seguro',
        currency: 'EUR',
        startDate: '2026-01-01',
        documentUrl: 'https://paperless.example.test/documents/7',
      })
    ).id;

    const listed = async (householdId: string) => (await contracts.list(householdId)).find((c) => c.id === id);
    expect((await listed(A.householdId))?.documentUrl).toBe('https://paperless.example.test/documents/7');
    expect(await listed(B.householdId)).toBeUndefined();

    await contracts.update(A.householdId, id, { documentUrl: 'http://nas.local:8080/seguro.pdf' });
    expect((await listed(A.householdId))?.documentUrl).toBe('http://nas.local:8080/seguro.pdf');

    await contracts.update(A.householdId, id, { documentUrl: null });
    expect((await listed(A.householdId))?.documentUrl).toBeNull();
  });
});
