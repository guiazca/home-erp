/**
 * Settlement of expected charges under concurrency (QA-001 CON-015, CON-004,
 * CON-003; mutation M43). Real PostgreSQL, synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { TransferPairingService } from '../../src/modules/finance/transfers/transfer-pairing.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { addDays } from '../../src/shared/dates';
import { newId } from '../../src/shared/id';

const { prisma, accounts, cards, transactions } = connect();
const recurring = new RecurringService(prisma);
const pairing = new TransferPairingService(prisma, transactions, new ExchangeRatesService(prisma), cards);

const ROUNDS = 12;

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const account = async (name: string) =>
    (
      await accounts.create(h, {
        name: `${name} ${newId().slice(-6)}`,
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '5000',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;
  const bank = await account('Banco');
  const savings = await account('Poupança');
  const rule = async (name: string) => {
    const r = await recurring.create(h, {
      name: `${name} ${newId().slice(-6)}`,
      accountId: bank,
      categoryId: H.expenseCategoryId,
      expectedAmount: '800',
      currency: 'EUR',
      frequency: 'MONTHLY',
      dayOfMonth: 5,
      startDate: day('2026-01-01'),
    });
    const charges = await prisma.expectedCharge.findMany({ where: { ruleId: r.id }, orderBy: { dueDate: 'asc' } });
    return { id: r.id, charges };
  };
  const spend = (amount = '950') =>
    transactions.createExpense(h, {
      accountId: bank,
      categoryId: H.expenseCategoryId,
      amount,
      currency: 'EUR',
      date: day('2026-11-26'),
      description: 'Pagamento',
    });
  return { ...H, h, bank, savings, rule, spend };
}

/** Independent oracle: what must be true after any interleaving, read straight from the tables. */
async function assertSettlementInvariants(householdId: string) {
  const charges = await prisma.expectedCharge.findMany({ where: { rule: { householdId } }, include: { transaction: true } });
  for (const c of charges) {
    if (c.status === 'MATCHED') {
      expect(c.transaction, `charge ${c.id} is paid without a payment`).not.toBeNull();
      expect(c.transaction!.status, `charge ${c.id} is paid by a cancelled movement`).not.toBe('CANCELLED');
    } else {
      expect(c.transaction, `charge ${c.id} is ${c.status} but has a payment`).toBeNull();
    }
  }
  const cancelled = await prisma.transaction.count({ where: { householdId, status: 'CANCELLED', expectedChargeId: { not: null } } });
  expect(cancelled).toBe(0);
}

const ledger = async (householdId: string) =>
  (await prisma.posting.findMany({ where: { transaction: { householdId } }, orderBy: { id: 'asc' } })).map(
    (p) => `${p.id}:${p.amount.toString()}:${p.currency}`,
  );

const outcomes = (results: PromiseSettledResult<unknown>[]) => results.filter((r) => r.status === 'fulfilled').length;

describe('CON-015: one expense settles one charge', () => {
  it('two matches of the same movement in parallel: exactly one wins', async () => {
    const w = await world('SET-TWICE');
    const a = await w.rule('A');
    const b = await w.rule('B');
    for (let i = 0; i < 6; i++) {
      const paid = await w.spend();
      const before = await ledger(w.h);
      const results = await Promise.allSettled([
        recurring.matchCharge(w.h, a.charges[i]!.id, paid.id),
        recurring.matchCharge(w.h, b.charges[i]!.id, paid.id),
      ]);
      expect(outcomes(results), `round ${i}`).toBe(1);
      expect(await ledger(w.h)).toEqual(before);
      await assertSettlementInvariants(w.h);
    }
  });

  it('match against cancel never leaves a charge paid by a cancelled movement', async () => {
    const w = await world('SET-CANCEL');
    const a = await w.rule('A');
    const b = await w.rule('B');
    const charges = [...a.charges, ...b.charges];
    for (let i = 0; i < ROUNDS; i++) {
      const paid = await w.spend();
      // Alternates which side is sent first.
      const match = () => recurring.matchCharge(w.h, charges[i]!.id, paid.id);
      const cancel = () => transactions.cancel(w.h, paid.id, 'engano');
      await Promise.allSettled(i % 2 ? [match(), cancel()] : [cancel(), match()]);
      await assertSettlementInvariants(w.h);
      expect((await prisma.expectedCharge.findUniqueOrThrow({ where: { id: charges[i]!.id } })).status).toBe('EXPECTED');
    }
  });

  it('match against pairing the movement as a transfer never leaves a paid charge behind', async () => {
    const w = await world('SET-PAIR');
    const a = await w.rule('A');
    const b = await w.rule('B');
    const charges = [...a.charges, ...b.charges];
    for (let i = 0; i < ROUNDS; i++) {
      const amount = `${100 + i}`;
      const debit = await w.spend(amount);
      const credit = await transactions.createIncome(w.h, {
        accountId: w.savings,
        categoryId: w.incomeCategoryId,
        amount,
        currency: 'EUR',
        date: day('2026-11-26'),
        description: 'Entrada',
      });
      await Promise.allSettled([recurring.matchCharge(w.h, charges[i]!.id, debit.id), pairing.pair(w.h, debit.id, credit.id)]);
      await assertSettlementInvariants(w.h);
    }
  });

  it('another household cannot match with this movement or charge, and nothing changes', async () => {
    const w = await world('SET-ISO-A');
    const other = await world('SET-ISO-B');
    const mine = await w.rule('A');
    const theirs = await other.rule('B');
    const paid = await w.spend();
    await expect(recurring.matchCharge(other.h, theirs.charges[0]!.id, paid.id)).rejects.toMatchObject({ status: 404 });
    await expect(recurring.matchCharge(other.h, mine.charges[0]!.id, paid.id)).rejects.toMatchObject({ status: 404 });
    await expect(recurring.matchCharge(w.h, theirs.charges[0]!.id, paid.id)).rejects.toMatchObject({ status: 404 });
    await assertSettlementInvariants(w.h);
    await assertSettlementInvariants(other.h);
    expect(await prisma.expectedCharge.count({ where: { ruleId: { in: [mine.id, theirs.id] }, status: 'MATCHED' } })).toBe(0);
  });
});

describe('CON-004 / CON-003: the checks never overwrite a decision nor repeat an alert', () => {
  /** A moment after every generated charge is past its tolerance. */
  const lateFor = (charges: Array<{ dueDate: Date }>) => addDays(charges.at(-1)!.dueDate, 30);

  const alertsOf = (chargeId: string) => prisma.reviewItem.findMany({ where: { kind: 'MISSING_CHARGE', subjectId: chargeId } });

  it('parallel runs raise one alert per charge', async () => {
    const w = await world('CHK-PAR');
    for (let i = 0; i < 4; i++) {
      const r = await w.rule(`R${i}`);
      const at = lateFor(r.charges);
      await Promise.all(Array.from({ length: 5 }, () => recurring.detectMissingCharges(w.h, at)));
      for (const c of r.charges) expect(await alertsOf(c.id), `round ${i}`).toHaveLength(1);
      expect(await prisma.discrepancy.count({ where: { householdId: w.h, type: 'MISSING_CHARGE' } })).toBe((i + 1) * r.charges.length);
    }
  });

  it('the count of flagged charges is the number actually flagged', async () => {
    const w = await world('CHK-COUNT');
    const r = await w.rule('R');
    const at = lateFor(r.charges);
    const counts = await Promise.all(Array.from({ length: 4 }, () => recurring.detectMissingCharges(w.h, at)));
    expect(counts.reduce((a, b) => a + b, 0)).toBe(r.charges.length);
  });

  it('a run against a match or a dismissal never puts the charge back as missing', async () => {
    const w = await world('CHK-RACE');
    for (let i = 0; i < ROUNDS; i++) {
      const r = await w.rule(`R${i}`);
      const at = lateFor(r.charges);
      const [paidCharge, dismissed] = [r.charges.at(-1)!, r.charges.at(-2)!];
      const paid = await w.spend('800');
      const run = recurring.detectMissingCharges(w.h, at);
      // A little later on odd rounds, so the decision lands while the run is writing.
      const later = async <T>(fn: () => Promise<T>) => {
        await new Promise((resolve) => setTimeout(resolve, (i % 4) * 4));
        return fn();
      };
      const results = await Promise.allSettled([
        run,
        later(() => recurring.matchCharge(w.h, paidCharge.id, paid.id)),
        later(() => recurring.dismissCharge(w.h, dismissed.id, 'não vem')),
      ]);
      expect(outcomes(results), `round ${i}`).toBe(3);
      const after = await prisma.expectedCharge.findMany({ where: { id: { in: [paidCharge.id, dismissed.id] } } });
      expect(after.find((c) => c.id === paidCharge.id)!.status, `round ${i}`).toBe('MATCHED');
      expect(after.find((c) => c.id === dismissed.id)!.status, `round ${i}`).toBe('DISMISSED');
      for (const c of [paidCharge, dismissed]) {
        expect(
          (await alertsOf(c.id)).filter((a) => a.status === 'OPEN'),
          `round ${i}`,
        ).toHaveLength(0);
      }
      await assertSettlementInvariants(w.h);
    }
  });

  it('M43: nothing is missing on the last day of the tolerance; it is on the next', async () => {
    const w = await world('CHK-EDGE');
    const r = await w.rule('R');
    const first = r.charges[0]!;
    const { toleranceDays } = await prisma.recurringRule.findUniqueOrThrow({ where: { id: r.id } });
    await recurring.detectMissingCharges(w.h, addDays(first.dueDate, toleranceDays));
    expect(await alertsOf(first.id)).toHaveLength(0);
    await recurring.detectMissingCharges(w.h, addDays(first.dueDate, toleranceDays + 1));
    expect(await alertsOf(first.id)).toHaveLength(1);
  });
});
