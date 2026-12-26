/** Regressions for the defects found by the independent review of 26/11/2026. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { BenefitCardsService } from '../../src/modules/finance/benefit-cards/benefit-cards.service';
import { TransferPairingService } from '../../src/modules/finance/transfers/transfer-pairing.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { BillsService } from '../../src/modules/finance/bills/bills.service';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { DashboardService } from '../../src/modules/finance/dashboard/dashboard.controller';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { newId } from '../../src/shared/id';

const { prisma, ledger, cards, accounts, transactions } = connect();
const benefits = new BenefitCardsService(prisma, ledger, accounts);
const pairing = new TransferPairingService(prisma, transactions, new ExchangeRatesService(prisma), cards);
const contracts = new ContractsService(prisma);
const audit = new ContractAuditService(prisma);
const providers = new ProvidersService(prisma);
const bills = new BillsService(prisma);
const dashboard = new DashboardService(
  prisma,
  accounts,
  new CalendarService(prisma),
  new ReportsService(prisma, new ExchangeRatesService(prisma)),
);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const bankAccount = async (h: string, currency = 'EUR') =>
  (
    await accounts.create(h, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency,
      openingBalance: '1000',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
const benefitCard = async (h: string) =>
  (
    await benefits.create(h, {
      name: `Refeição ${newId().slice(-6)}`,
      currency: 'EUR',
      openingBalance: '100',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
const balance = async (h: string, id: string) =>
  (await accounts.listWithBalances(h, { role: 'OWNER', personId: null })).find((a) => a.id === id)!.balance;
const spend = async (h: { householdId: string; expenseCategoryId: string }, accountId: string, amount: string, date = '2026-11-10') =>
  (
    await transactions.createExpense(h.householdId, {
      accountId,
      categoryId: h.expenseCategoryId,
      amount,
      currency: 'EUR',
      date: day(date),
      description: 'x',
    })
  ).id;

describe('1. pairing never rewrites benefit card movements', () => {
  it('refuses to turn a refund (or a card purchase) into a transfer, writing nothing', async () => {
    const H = await makeHousehold(prisma, 'RF-PAIR');
    const card = await benefitCard(H.householdId);
    const bank = await bankAccount(H.householdId);
    const purchase = await benefits.purchase(H.householdId, card, {
      amount: '65',
      categoryId: H.expenseCategoryId,
      date: day('2026-11-10'),
      description: 'c',
    });
    const refund = await benefits.reverse(H.householdId, card, purchase.id, { amount: '15', date: day('2026-11-10') });
    const unrelated = await spend(H, bank, '15');
    const incomeLike = (
      await transactions.createIncome(H.householdId, {
        accountId: bank,
        categoryId: H.incomeCategoryId,
        amount: '65',
        currency: 'EUR',
        date: day('2026-11-10'),
        description: 'r',
      })
    ).id;

    await expect(pairing.pair(H.householdId, unrelated, refund.id)).rejects.toBeInstanceOf(BadRequestException);
    await expect(pairing.pair(H.householdId, purchase.id, incomeLike)).rejects.toBeInstanceOf(BadRequestException);

    expect(await prisma.transaction.count({ where: { householdId: H.householdId, status: 'CANCELLED' } })).toBe(0);
    expect(await balance(H.householdId, card)).toBe('50.000000');
  });

  it('concurrent pairing of the same two movements creates one transfer', async () => {
    const H = await makeHousehold(prisma, 'RF-PAIRRACE');
    const a = await bankAccount(H.householdId);
    const b = await bankAccount(H.householdId);
    const debit = await spend(H, a, '30');
    const credit = (
      await transactions.createIncome(H.householdId, {
        accountId: b,
        categoryId: H.incomeCategoryId,
        amount: '30',
        currency: 'EUR',
        date: day('2026-11-10'),
        description: 'r',
      })
    ).id;

    await Promise.allSettled([1, 2, 3].map(() => pairing.pair(H.householdId, debit, credit)));

    expect(await prisma.transaction.count({ where: { householdId: H.householdId, kind: 'TRANSFER' } })).toBe(1);
    expect(await balance(H.householdId, a)).toBe('970.000000');
  });
});

describe('2. recategorising cannot race a refund', () => {
  it('never leaves a purchase and its refund in different categories', async () => {
    for (let i = 0; i < 15; i++) {
      const H = await makeHousehold(prisma, `RF-RECAT-${i}`);
      const other = newId();
      await prisma.category.create({ data: { id: other, householdId: H.householdId, name: 'Outra', type: 'EXPENSE' } });
      const card = await benefitCard(H.householdId);
      const p = await benefits.purchase(H.householdId, card, {
        amount: '20',
        categoryId: H.expenseCategoryId,
        date: day('2026-11-10'),
        description: 'c',
      });

      await Promise.allSettled([
        benefits.reverse(H.householdId, card, p.id, { amount: '5', date: day('2026-11-11') }),
        transactions.recategorize(H.householdId, p.id, other),
      ]);

      const rows = await prisma.posting.findMany({
        where: { transaction: { householdId: H.householdId, kind: 'EXPENSE' }, categoryId: { not: null } },
      });
      expect(new Set(rows.map((r) => r.categoryId)).size).toBe(1);
    }
  });
});

describe('3. an idempotency key only replays the same request', () => {
  it('refuses the same key with another purchase, split, category or description', async () => {
    const H = await makeHousehold(prisma, 'RF-IDEM');
    const other = newId();
    await prisma.category.create({ data: { id: other, householdId: H.householdId, name: 'Outra', type: 'EXPENSE' } });
    const card = await benefitCard(H.householdId);
    const bank = await bankAccount(H.householdId);
    const base = {
      amount: '10',
      categoryId: H.expenseCategoryId,
      date: day('2026-11-10'),
      description: 'c',
      idempotencyKey: 'key-purchase-1',
    };
    const first = await benefits.purchase(H.householdId, card, base);
    const second = await benefits.purchase(H.householdId, card, { ...base, idempotencyKey: 'key-purchase-2' });

    for (const changed of [
      { ...base, categoryId: other },
      { ...base, description: 'outra' },
      { ...base, amount: '35', otherPayment: { accountId: bank, amount: '25' } },
    ]) {
      await expect(benefits.purchase(H.householdId, card, changed)).rejects.toBeInstanceOf(ConflictException);
    }
    const refund = { amount: '2', date: day('2026-11-11'), idempotencyKey: 'key-refund-0001' };
    await benefits.reverse(H.householdId, card, first.id, refund);
    await expect(benefits.reverse(H.householdId, card, second.id, refund)).rejects.toBeInstanceOf(ConflictException);
    expect((await benefits.reverse(H.householdId, card, first.id, refund)).replayed).toBe(true);
    expect((await benefits.purchase(H.householdId, card, base)).replayed).toBe(true);
  });
});

async function withContract(label: string) {
  const H = await makeHousehold(prisma, label);
  const providerId = (await providers.create(H.householdId, { name: 'Fornecedor Ficticio' })).id;
  const contract = async (amount: string) =>
    (
      await contracts.create(H.householdId, {
        providerId,
        name: `C ${amount}`,
        currency: 'EUR',
        startDate: '2026-01-01',
        contractedAmount: amount,
      })
    ).id;
  const bill = async (contractId: string, total: string) =>
    (
      await bills.create(H.householdId, {
        providerId,
        contractId,
        currency: 'EUR',
        totalAmount: total,
        periodStart: day('2026-10-01'),
        periodEnd: day('2026-10-31'),
        issueDate: day('2026-10-31'),
        dueDate: day('2026-11-05'),
      })
    ).id;
  const open = () => prisma.reviewItem.findMany({ where: { householdId: H.householdId, status: 'OPEN' }, include: { discrepancy: true } });
  return { ...H, contract, bill, open, bank: await bankAccount(H.householdId) };
}

describe('4 and 5. debit alerts belong to one contract and can be closed', () => {
  it('auditing the same debit against another contract leaves the first alert alone', async () => {
    const S = await withContract('RF-ALERT');
    const a = await S.contract('39.90');
    const b = await S.contract('49.90');
    const debit = await spend(S, S.bank, '49.90');

    await audit.auditDebit(S.householdId, a, debit, true);
    const other = await audit.auditDebit(S.householdId, b, debit, true);

    expect(other.alerts).toEqual({ created: 0, reopened: 0, closed: 0 });
    expect(await S.open()).toHaveLength(1);
  });

  it.each(['cancel', 'link'] as const)('closes the debit alert when the debit gets a bill or is cancelled (%s)', async (how) => {
    const S = await withContract(`RF-CLOSE-${how}`);
    const c = await S.contract('39.90');
    const debit = await spend(S, S.bank, '49.90');
    await audit.auditDebit(S.householdId, c, debit, true);

    if (how === 'cancel') await transactions.cancel(S.householdId, debit, 'engano');
    else await audit.linkPayment(S.householdId, await S.bill(c, '49.90'), debit);

    expect(await S.open()).toHaveLength(0);
  });
});

describe('8. refunds reduce what a linked debit paid', () => {
  it('does not call a refunded bill conformant', async () => {
    const S = await withContract('RF-NET');
    const c = await S.contract('40');
    const bill = await S.bill(c, '40');
    const card = await benefitCard(S.householdId);
    const p = await benefits.purchase(S.householdId, card, {
      amount: '40',
      categoryId: S.expenseCategoryId,
      date: day('2026-11-02'),
      description: 'c',
    });
    await audit.linkPayment(S.householdId, bill, p.id);
    await benefits.reverse(S.householdId, card, p.id, { amount: '40', date: day('2026-11-03') });

    const result = await audit.auditBill(S.householdId, bill, false);

    // C7-C: the money is back, but the bill stays paid until someone says why.
    expect([result.debited, result.settlement.pending]).toEqual(['40.000000', '40.000000']);
    expect(result.status).toBe('SETTLEMENT_PENDING');
  });
});

describe('6. installments of a paid statement are no longer commitments', () => {
  it('drops them from the next 30 days', async () => {
    const H = await makeHousehold(prisma, 'RF-PAID');
    const bank = await bankAccount(H.householdId);
    const credit = await cards.create(H.householdId, { name: 'Crédito', currency: 'EUR', closingDay: 20, dueDay: 28 });
    await transactions.createInstallmentPurchase(H.householdId, {
      cardId: credit.id,
      categoryId: H.expenseCategoryId,
      totalAmount: '300',
      installmentCount: 3,
      currency: 'EUR',
      purchaseDate: day('2026-11-10'),
      description: 'p',
    });
    await transactions.payCardStatement(H.householdId, { cardId: credit.id, fromAccountId: bank, amount: '100', date: day('2026-11-14') });

    const { upcoming } = await dashboard.summary(H.householdId, { role: 'OWNER', personId: null }, day('2026-11-15'));

    expect(upcoming.items).toEqual([]);
    expect(upcoming.totalByCurrency).toEqual({});
  });
});

describe('older: currency codes in transfers', () => {
  it('"EUR" and "eur" are the same currency: the amount never moves twice', async () => {
    const H = await makeHousehold(prisma, 'RF-CASE');
    const a = await bankAccount(H.householdId);
    const b = await bankAccount(H.householdId);

    await transactions.createTransfer(H.householdId, {
      fromAccountId: a,
      toAccountId: b,
      amount: '100',
      currency: 'EUR',
      receivedAmount: '100',
      receivedCurrency: 'eur',
      date: day('2026-11-10'),
      description: 't',
    });

    expect(await balance(H.householdId, a)).toBe('900.000000');
    expect(await balance(H.householdId, b)).toBe('1100.000000');
  });
});

describe('unconfirmed by the review: "_" and "%" in case-insensitive name checks', () => {
  it('providers whose names only match as a LIKE pattern are different', async () => {
    const H = await makeHousehold(prisma, 'RF-LIKE');
    await providers.create(H.householdId, { name: 'AXB' });
    await expect(providers.create(H.householdId, { name: 'A_B' })).resolves.toBeTruthy();
    await expect(providers.create(H.householdId, { name: '%' })).resolves.toBeTruthy();
    await expect(providers.create(H.householdId, { name: 'a_b' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('an account is not attached to another institution that matches as a pattern', async () => {
    const H = await makeHousehold(prisma, 'RF-LIKE-INST');
    const make = (institutionName: string) =>
      accounts.create(H.householdId, { name: institutionName, kind: 'ASSET', type: 'CHECKING', currency: 'EUR', institutionName });
    const first = await make('Banco X');
    const second = await make('Banco _');
    expect(second.institutionId).not.toBe(first.institutionId);
  });
});
