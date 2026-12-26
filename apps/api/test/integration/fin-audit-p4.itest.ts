import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { newId } from '../../src/shared/id';

// Regression tests for the P4 findings of the financial audit.
const { prisma } = connect();
const contracts = new ContractsService(prisma);

let H: Awaited<ReturnType<typeof makeHousehold>>;
let providerId: string;
beforeAll(async () => {
  await prisma.$connect();
  H = await makeHousehold(prisma, 'P4');
  providerId = newId();
  await prisma.provider.create({ data: { id: providerId, householdId: H.householdId, name: 'Fornecedor' } });
});
afterAll(async () => {
  await prisma.$disconnect();
});

const newContract = (currency = 'EUR') =>
  contracts.create(H.householdId, { providerId, name: 'Contrato', startDate: '2026-01-01', currency });

describe('contract amounts and a change of currency (FIN-044)', () => {
  it('validates the amounts with the currency of the same request', async () => {
    const { id } = await newContract('EUR');
    await expect(contracts.update(H.householdId, id, { currency: 'JPY', contractedAmount: '10.50' })).rejects.toThrow(BadRequestException);
    const { id: yen } = await newContract('JPY');
    await contracts.update(H.householdId, yen, { currency: 'EUR', contractedAmount: '10.50' });
    expect((await prisma.contract.findUniqueOrThrow({ where: { id: yen } })).contractedAmount?.toString()).toBe('10.5');
  });
});
