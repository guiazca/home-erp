import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { householdToday } from '../../src/shared/household-today';
import { newId } from '../../src/shared/id';

// Regression tests for the P4 findings of the financial audit.
const { prisma } = connect();
const contracts = new ContractsService(prisma);
const recurring = new RecurringService(prisma);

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

describe('a new amount together with pause or resume (FIN-040)', () => {
  it('reaches the charge due today', async () => {
    const today = await householdToday(prisma, H.householdId);
    const { id } = await recurring.create(H.householdId, {
      name: 'Renda',
      categoryId: H.expenseCategoryId,
      expectedAmount: '10.00',
      currency: 'EUR',
      frequency: 'MONTHLY',
      dayOfMonth: today.getUTCDate(),
      startDate: today,
    });
    const dueToday = () => prisma.expectedCharge.findFirstOrThrow({ where: { ruleId: id, dueDate: today } });

    await recurring.update(H.householdId, id, { expectedAmount: '20.00', isActive: false });
    expect((await dueToday()).expectedAmount?.toString()).toBe('20');
    await recurring.update(H.householdId, id, { expectedAmount: '30.00', isActive: true });
    expect((await dueToday()).expectedAmount?.toString()).toBe('30');
  });
});
