/** Contracts, providers and the three-level audit against real PostgreSQL. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { ContractAuditService, AUTO_RESOLUTION } from '../../src/modules/finance/contracts/contract-audit.service';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { BillsService } from '../../src/modules/finance/bills/bills.service';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { InboxService } from '../../src/modules/finance/inbox/inbox.controller';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions } = connect();
const contracts = new ContractsService(prisma);
const audit = new ContractAuditService(prisma);
const providers = new ProvidersService(prisma);
const bills = new BillsService(prisma);
const recurring = new RecurringService(prisma);
const inbox = new InboxService(prisma, recurring);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function setup(label: string, terms: Record<string, unknown> = {}) {
  const H = await makeHousehold(prisma, label);
  const provider = await providers.create(H.householdId, { name: 'Telecom Ficticia', serviceType: 'telecom' });
  const contract = await contracts.create(H.householdId, {
    providerId: provider.id,
    name: 'Internet',
    currency: 'EUR',
    startDate: '2026-01-01',
    contractedAmount: '39.90',
    ...terms,
  });
  const bank = await accounts.create(H.householdId, {
    name: 'Banco',
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '1000',
  });
  const debit = async (amount: string, date = '2026-10-20', currency = 'EUR', accountId = bank.id) =>
    (
      await transactions.createExpense(H.householdId, {
        accountId,
        categoryId: H.expenseCategoryId,
        amount,
        currency,
        date: day(date),
        description: 'Débito fictício',
      })
    ).id;
  const bill = async (totalAmount: string, dueDate = '2026-11-05') =>
    (
      await bills.create(H.householdId, {
        providerId: provider.id,
        contractId: contract.id,
        currency: 'EUR',
        totalAmount,
        // Several bills of one period and amount on purpose (two meters).
        allowDuplicate: true,
        periodStart: day('2026-10-01'),
        periodEnd: day('2026-10-31'),
        issueDate: day('2026-10-31'),
        dueDate: day(dueDate),
      })
    ).id;
  const openItems = () => prisma.reviewItem.findMany({ where: { householdId: H.householdId, status: 'OPEN' } });
  return { ...H, providerId: provider.id, contractId: contract.id, bankId: bank.id, debit, bill, openItems };
}

/** Everything an audit must never modify. */
const originals = async (householdId: string) => ({
  bills: await prisma.bill.findMany({ where: { householdId }, orderBy: { id: 'asc' } }),
  contracts: await prisma.contract.findMany({ where: { householdId }, orderBy: { id: 'asc' } }),
  postings: await prisma.posting.findMany({ where: { transaction: { householdId } }, orderBy: { id: 'asc' } }),
});

describe('mandatory scenario: contracted 39.90, debited 49.90', () => {
  it('explains the 10.00 difference, shows it in the inbox and preserves every original', async () => {
    const S = await setup('CTR-DEBIT');
    const tx = await S.debit('49.90');
    const before = await originals(S.householdId);

    const preview = await audit.auditDebit(S.householdId, S.contractId, tx, false);
    expect(await S.openItems()).toHaveLength(0); // reading raises nothing
    const recorded = await audit.auditDebit(S.householdId, S.contractId, tx, true);

    expect(preview).toMatchObject({ contracted: '39.900000', debited: '49.900000', status: 'DIVERGENT' });
    expect(recorded.alerts).toEqual({ created: 1, reopened: 0, closed: 0 });
    const [item] = (await inbox.list(S.householdId, { role: 'OWNER', personId: null })).items;
    expect(item!.evidence).toMatchObject({
      detectedByRule: 'contract-three-level-audit',
      expectedAmount: '39.9',
      actualAmount: '49.9',
      deltaAmount: '10',
    });
    expect(item!.evidence!.explanation).toContain('diferença de 10,00 EUR');
    expect(item!.evidence!.detail).toMatchObject({ contractId: S.contractId, transactionId: tx });
    expect(await originals(S.householdId)).toEqual(before);
  });

  it('never repeats the alert: sequentially, concurrently, or after the user dismisses it', async () => {
    const S = await setup('CTR-REPEAT');
    const tx = await S.debit('49.90');
    const run = () => audit.auditDebit(S.householdId, S.contractId, tx, true);

    await Promise.all([run(), run(), run(), run()]);
    await run();
    expect(await prisma.reviewItem.count({ where: { householdId: S.householdId } })).toBe(1);

    const [item] = await S.openItems();
    await inbox.resolve(S.householdId, item!.id, 'DISMISSED', 'combinado com o fornecedor', newId());
    expect((await run()).alerts).toEqual({ created: 0, reopened: 0, closed: 0 });
    expect(await S.openItems()).toHaveLength(0);
  });

  it('stays silent within the configured tolerance', async () => {
    const S = await setup('CTR-TOL', { toleranceAmount: '10.00' });
    const result = await audit.auditDebit(S.householdId, S.contractId, await S.debit('49.90'), true);
    expect(result.status).toBe('CONFORMANT');
    expect(await S.openItems()).toHaveLength(0);
  });
});

describe('contract × bill × bank', () => {
  it('links debits to a bill, separates the two kinds of divergence and closes what stops diverging', async () => {
    const S = await setup('CTR-3L');
    const bill = await S.bill('39.90');
    const wrong = await S.debit('49.90', '2026-11-02');
    const right = await S.debit('39.90', '2026-11-03');

    expect((await audit.auditBill(S.householdId, bill, false)).status).toBe('PAYMENT_NOT_FOUND');
    await audit.linkPayment(S.householdId, bill, wrong);
    const first = await audit.auditBill(S.householdId, bill, true);
    expect(first.findings.map((f) => f.type)).toEqual(['PAYMENT_MISMATCH']);
    expect(first.alerts).toMatchObject({ created: 1 });

    await audit.unlinkPayment(S.householdId, bill, wrong, 'engano');
    await audit.linkPayment(S.householdId, bill, right);
    const second = await audit.auditBill(S.householdId, bill, true);
    expect(second).toMatchObject({ status: 'CONFORMANT', alerts: { created: 0, closed: 1 } });
    expect(await prisma.reviewItem.findFirst({ where: { householdId: S.householdId } })).toMatchObject({
      status: 'RESOLVED',
      resolution: AUTO_RESOLUTION,
    });

    // The same wrong figures come back: the same alert reopens, no copy.
    await audit.unlinkPayment(S.householdId, bill, right, 'engano');
    await audit.linkPayment(S.householdId, bill, wrong);
    expect((await audit.auditBill(S.householdId, bill, true)).alerts).toEqual({ created: 0, reopened: 1, closed: 0 });
    expect(await prisma.discrepancy.count({ where: { householdId: S.householdId } })).toBe(1);

    const events = await prisma.auditEvent.findMany({
      where: { householdId: S.householdId, entityId: bill, action: { startsWith: 'bill.payment' } },
    });
    expect(events).toHaveLength(5);
  });

  it('reopens an alert closed automatically with the historical sentence stored before the code existed', async () => {
    const S = await setup('CTR-HIST');
    const bill = await S.bill('39.90');
    const wrong = await S.debit('49.90', '2026-11-02');
    const right = await S.debit('39.90', '2026-11-03');

    await audit.linkPayment(S.householdId, bill, wrong);
    expect((await audit.auditBill(S.householdId, bill, true)).alerts).toMatchObject({ created: 1 });
    await audit.unlinkPayment(S.householdId, bill, wrong, 'engano');
    await audit.linkPayment(S.householdId, bill, right);
    expect((await audit.auditBill(S.householdId, bill, true)).alerts).toMatchObject({ closed: 1 });

    // Same closing as before the code: the row holds the sentence that is already in the database.
    await prisma.reviewItem.updateMany({
      where: { householdId: S.householdId },
      data: { resolution: 'Fechado automaticamente: a divergência deixou de se aplicar.' },
    });

    await audit.unlinkPayment(S.householdId, bill, right, 'engano');
    await audit.linkPayment(S.householdId, bill, wrong);
    expect((await audit.auditBill(S.householdId, bill, true)).alerts).toEqual({ created: 0, reopened: 1, closed: 0 });
    expect(await S.openItems()).toHaveLength(1);
    expect(await prisma.discrepancy.count({ where: { householdId: S.householdId } })).toBe(1);
  });

  it('flags a supplier billing above the contract, also when the bank matches the bill', async () => {
    const S = await setup('CTR-SUPPLIER');
    const bill = await S.bill('47.99');
    await audit.linkPayment(S.householdId, bill, await S.debit('47.99', '2026-11-02'));
    const result = await audit.auditBill(S.householdId, bill, true);
    expect(result.findings.map((f) => f.type)).toEqual(['CONTRACT_MISMATCH']);
  });

  it('a cancelled debit stops counting as paid', async () => {
    const S = await setup('CTR-CANCEL');
    const bill = await S.bill('39.90');
    const tx = await S.debit('39.90', '2026-11-02');
    await audit.linkPayment(S.householdId, bill, tx);
    await transactions.cancel(S.householdId, tx, 'engano');
    expect(await audit.auditBill(S.householdId, bill, false)).toMatchObject({ status: 'PAYMENT_NOT_FOUND', debited: null });
  });

  it('refuses a second bill for one debit, even concurrently, and refuses other currencies and non-expenses', async () => {
    const S = await setup('CTR-LINK');
    const bill1 = await S.bill('39.90');
    const bill2 = await S.bill('39.90');
    const tx = await S.debit('39.90', '2026-11-02');
    const results = await Promise.allSettled([audit.linkPayment(S.householdId, bill1, tx), audit.linkPayment(S.householdId, bill2, tx)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);

    const brl = await accounts.create(S.householdId, {
      name: 'BRL',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'BRL',
      openingBalance: '1000',
    });
    const brlTx = await S.debit('39.90', '2026-11-02', 'BRL', brl.id);
    await expect(audit.linkPayment(S.householdId, bill1, brlTx)).rejects.toBeInstanceOf(BadRequestException);
    await expect(audit.auditDebit(S.householdId, S.contractId, brlTx, true)).rejects.toBeInstanceOf(BadRequestException);
    const income = await transactions.createIncome(S.householdId, {
      accountId: S.bankId,
      categoryId: S.incomeCategoryId,
      amount: '39.90',
      currency: 'EUR',
      date: day('2026-11-02'),
      description: 'x',
    });
    await expect(audit.linkPayment(S.householdId, bill1, income.id)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('isolation between households', () => {
  it('household B cannot read, link or audit anything of A, nor attach its own things to A', async () => {
    const A = await setup('CTR-ISO-A');
    const B = await setup('CTR-ISO-B');
    const billA = await A.bill('39.90');
    const billB = await B.bill('39.90');
    const txA = await A.debit('39.90');
    const txB = await B.debit('39.90');
    const h = B.householdId;
    const billInput = (providerId: string, contractId: string) => ({
      providerId,
      contractId,
      currency: 'EUR',
      totalAmount: '10',
      periodStart: day('2026-10-01'),
      periodEnd: day('2026-10-31'),
      issueDate: day('2026-10-31'),
      dueDate: day('2026-11-05'),
    });
    const attempts = [
      () => audit.auditBill(h, billA, true),
      () => audit.auditDebit(h, A.contractId, txB, true),
      () => audit.auditDebit(h, B.contractId, txA, true),
      () => audit.linkPayment(h, billA, txB),
      () => audit.linkPayment(h, billB, txA),
      () => audit.unlinkPayment(h, billA, txA, 'engano'),
      () => audit.billsOfContract(h, A.contractId),
      () => contracts.history(h, A.contractId),
      () => contracts.update(h, A.contractId, { name: 'x' }),
      () => contracts.update(h, B.contractId, { providerId: A.providerId }),
      () => contracts.update(h, B.contractId, { categoryId: A.expenseCategoryId }),
      () => providers.update(h, A.providerId, { name: 'x' }),
      () =>
        recurring.create(h, { name: 'r', currency: 'EUR', frequency: 'MONTHLY', startDate: day('2026-01-01'), contractId: A.contractId }),
      // Cross-household references on create: provider, contract, account and category of A.
      () => bills.create(h, billInput(A.providerId, B.contractId)),
      () => bills.create(h, billInput(B.providerId, A.contractId)),
      () =>
        recurring.create(h, {
          name: 'r',
          currency: 'EUR',
          frequency: 'MONTHLY',
          startDate: day('2026-01-01'),
          accountId: A.bankId,
          categoryId: B.expenseCategoryId,
        }),
      () =>
        recurring.create(h, {
          name: 'r',
          currency: 'EUR',
          frequency: 'MONTHLY',
          startDate: day('2026-01-01'),
          accountId: B.bankId,
          categoryId: A.expenseCategoryId,
        }),
      () => contracts.create(h, { providerId: A.providerId, name: 'x', currency: 'EUR', startDate: '2026-01-01', contractedAmount: '1' }),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toBeInstanceOf(NotFoundException);
    expect((await providers.list(h)).map((p) => p.id)).toEqual([B.providerId]);
    expect(await prisma.discrepancy.count({ where: { householdId: { in: [A.householdId, h] } } })).toBe(0);
  });
});

describe('contract terms and providers', () => {
  it('stores terms, validates the discount and category, and keeps before/after in the history', async () => {
    const S = await setup('CTR-TERMS', {
      contractedAmount: '49.90',
      discountAmount: '10',
      promoEndsOn: '2099-12-31',
      customerRef: 'REF-FICTICIA-9876',
    });
    let [view] = await contracts.list(S.householdId);
    expect(view).toMatchObject({
      priceType: 'FIXED',
      discountAmount: '10.000000',
      toleranceAmount: '0.000000',
      expectedToday: '39.900000',
      customerRef: '****9876',
    });

    await expect(contracts.update(S.householdId, S.contractId, { discountAmount: '60' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(contracts.update(S.householdId, S.contractId, { contractedAmount: null })).rejects.toBeInstanceOf(BadRequestException);
    await expect(contracts.update(S.householdId, S.contractId, { categoryId: S.incomeCategoryId })).rejects.toBeInstanceOf(
      BadRequestException,
    );

    await contracts.update(S.householdId, S.contractId, {
      contractedAmount: '54.90',
      categoryId: S.expenseCategoryId,
      customerRef: 'REF-NOVA-1111',
    });
    [view] = await contracts.list(S.householdId);
    expect(view).toMatchObject({ expectedToday: '44.900000', category: { id: S.expenseCategoryId } });
    const [latest] = (await contracts.history(S.householdId, S.contractId)).items;
    expect(latest!.changes).toContain('contractedAmount: 49.900000 → 54.900000');
    expect(latest!.changes).not.toContain('REF-');
  });

  it('does not move the currency or provider under existing bills', async () => {
    const S = await setup('CTR-MOVE');
    await S.bill('39.90');
    await expect(contracts.update(S.householdId, S.contractId, { currency: 'BRL' })).rejects.toBeInstanceOf(BadRequestException);
    const other = await providers.create(S.householdId, { name: 'Outro' });
    await expect(contracts.update(S.householdId, S.contractId, { providerId: other.id })).rejects.toBeInstanceOf(BadRequestException);
    await expect(contracts.update(S.householdId, S.contractId, { name: 'Pode mudar', currency: 'EUR' })).resolves.toBeUndefined();
  });

  it('archived providers keep history but take no new contracts or bills; names are unique per household', async () => {
    const S = await setup('CTR-PROV');
    await expect(providers.create(S.householdId, { name: 'telecom ficticia' })).rejects.toBeInstanceOf(ConflictException);
    await providers.update(S.householdId, S.providerId, { isActive: false, notes: 'fim' });
    await expect(S.bill('1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      contracts.create(S.householdId, { providerId: S.providerId, name: 'n', currency: 'EUR', startDate: '2026-01-01' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    // Existing contracts can still be edited.
    await expect(contracts.update(S.householdId, S.contractId, { providerId: S.providerId, isActive: false })).resolves.toBeUndefined();
    expect((await providers.list(S.householdId))[0]).toMatchObject({ isActive: false, contractCount: 1 });
    await providers.update(S.householdId, S.providerId, { isActive: true });
    await expect(S.bill('1')).resolves.toBeTruthy();
  });

  it('links a recurring rule to a contract only in the contract currency', async () => {
    const S = await setup('CTR-REC');
    const base = {
      name: 'Internet',
      frequency: 'MONTHLY' as const,
      startDate: day('2026-01-01'),
      expectedAmount: '39.90',
      contractId: S.contractId,
    };
    await expect(recurring.create(S.householdId, { ...base, currency: 'BRL' })).rejects.toBeInstanceOf(BadRequestException);
    await recurring.create(S.householdId, { ...base, currency: 'EUR' });
    expect((await recurring.list(S.householdId, { role: 'OWNER', personId: null }))[0]!.contractId).toBe(S.contractId);
  });
});

describe('one debit paying several bills', () => {
  it('splits by explicit amounts without double counting, and leaves the ledger untouched', async () => {
    const S = await setup('CTR-AGG', { contractedAmount: '40' });
    const b1 = await S.bill('40');
    const b2 = await S.bill('40');
    const debit = await S.debit('80', '2026-11-02');
    const before = await originals(S.householdId);

    await audit.linkPayment(S.householdId, b1, debit, undefined, '40');
    const partial = await audit.auditBill(S.householdId, b1, false);
    await audit.linkPayment(S.householdId, b2, debit); // the remainder: 40

    expect(partial.notes.join(' ')).toContain('faltam atribuir 40,00 EUR');
    for (const bill of [b1, b2]) {
      expect(await audit.auditBill(S.householdId, bill, true)).toMatchObject({ debited: '40.000000', status: 'CONFORMANT' });
    }
    expect(await originals(S.householdId)).toEqual(before);
    await expect(audit.linkPayment(S.householdId, await S.bill('40'), debit)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('never allocates more than the debit, also under concurrency', async () => {
    const S = await setup('CTR-AGG-RACE', { contractedAmount: '40' });
    const targets = await Promise.all([S.bill('40'), S.bill('40'), S.bill('40'), S.bill('40')]);
    const debit = await S.debit('100', '2026-11-02');

    const results = await Promise.allSettled(targets.map((b) => audit.linkPayment(S.householdId, b, debit, undefined, '40')));

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    const allocated = await prisma.billPayment.aggregate({ where: { transactionId: debit }, _sum: { amount: true } });
    expect(allocated._sum.amount!.toString()).toBe('80');
    // Each refusal has its own type, not any error (a 500 would pass a bare toThrow()).
    for (const amount of ['0', '20.000001']) {
      await expect(audit.linkPayment(S.householdId, targets[0]!, await S.debit('20'), undefined, amount)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    // The smallest valid overshoot of the 20 that remains on a fresh debit is refused too.
    await expect(audit.linkPayment(S.householdId, await S.bill('40'), await S.debit('20'), undefined, '20.01')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('an overpaying debit linked without an amount is still detected', async () => {
    const S = await setup('CTR-AGG-OVER');
    const bill = await S.bill('39.90');
    await audit.linkPayment(S.householdId, bill, await S.debit('49.90', '2026-11-02'));
    expect((await audit.auditBill(S.householdId, bill, false)).findings.map((f) => f.type)).toEqual(['PAYMENT_MISMATCH']);
  });
});

describe('automatic detection', () => {
  it('a sweep raises each divergence once and nothing without new facts', async () => {
    const S = await setup('CTR-SWEEP');
    await S.bill('49.90');
    await S.bill('39.90');
    const today = day('2026-11-26');

    expect(await audit.sweep(S.householdId, today)).toEqual({ audited: 2, created: 1 });
    expect(await audit.sweep(S.householdId, today)).toEqual({ audited: 2, created: 0 });
    expect(await S.openItems()).toHaveLength(1);
    expect(await prisma.billPayment.count({ where: { householdId: S.householdId } })).toBe(0); // never links
  });
});

describe('race: changing a contract while its first bill is written', () => {
  it('never leaves a bill in a currency or provider the contract no longer has', async () => {
    for (let i = 0; i < 20; i++) {
      const S = await setup(`CTR-RACE-${i}`);
      await Promise.allSettled([
        contracts.update(S.householdId, S.contractId, { currency: 'BRL' }),
        S.bill('39.90'),
        recurring.create(S.householdId, {
          name: 'r',
          currency: 'EUR',
          frequency: 'MONTHLY',
          startDate: day('2026-01-01'),
          contractId: S.contractId,
        }),
      ]);
      const contract = await prisma.contract.findUniqueOrThrow({
        where: { id: S.contractId },
        include: { bills: true, recurring: true },
      });
      expect(contract.bills.every((b) => b.currency === contract.currency)).toBe(true);
      expect(contract.recurring.every((r) => r.currency === contract.currency)).toBe(true);
    }
  });
});
