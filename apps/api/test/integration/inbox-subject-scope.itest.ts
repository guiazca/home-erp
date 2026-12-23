/**
 * The subject of an inbox alert is shown only when the household owns it (#inbox subject).
 * An alert row names its subject by type and id with no foreign key, so an alert of one
 * household can name a record of another. Real PostgreSQL, synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { InboxService } from '../../src/modules/finance/inbox/inbox.controller';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions } = connect();
const recurring = new RecurringService(prisma);
const providers = new ProvidersService(prisma);
const inbox = new InboxService(prisma, recurring);

const OWNER = { role: 'OWNER', personId: null } as const;
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

/** One record of every subject type that an alert can name, in one household. */
async function subjectsOf(label: string) {
  const H = await makeHousehold(prisma, label);
  const provider = await providers.create(H.householdId, { name: `Fornecedor ${label}`, serviceType: 'water' });
  const billId = newId();
  await prisma.bill.create({
    data: {
      id: billId,
      householdId: H.householdId,
      providerId: provider.id,
      periodStart: day('2026-09-01'),
      periodEnd: day('2026-09-30'),
      issueDate: day('2026-10-02'),
      dueDate: day('2026-10-15'),
      totalAmount: '10.00',
      currency: 'EUR',
    },
  });
  const bank = await accounts.create(H.householdId, {
    name: `Banco ${label}`,
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '100',
  });
  const tx = await transactions.createExpense(H.householdId, {
    accountId: bank.id,
    categoryId: H.expenseCategoryId,
    amount: '5.00',
    currency: 'EUR',
    date: day('2026-10-20'),
    description: 'Débito fictício',
  });
  const ruleId = newId();
  await prisma.recurringRule.create({
    data: {
      id: ruleId,
      householdId: H.householdId,
      name: `Renda ${label}`,
      frequency: 'MONTHLY',
      dayOfMonth: 5,
      currency: 'EUR',
      expectedAmount: '10',
      startDate: day('2026-01-01'),
    },
  });
  const chargeId = newId();
  await prisma.expectedCharge.create({
    data: { id: chargeId, ruleId, dueDate: day('2026-10-05'), expectedAmount: '10', currency: 'EUR', status: 'EXPECTED' },
  });
  return { householdId: H.householdId, billId, txId: tx.id, chargeId, accountId: bank.id };
}

/** An open alert of `householdId` naming the given subject. */
async function alertOn(householdId: string, title: string, subjectType: string, subjectId: string) {
  await prisma.reviewItem.create({ data: { id: newId(), householdId, kind: 'DISCREPANCY', title, subjectType, subjectId } });
}

async function subjectByTitle(householdId: string, title: string) {
  const page = await inbox.list(householdId, OWNER, 'OPEN', { limit: 200 });
  const item = page.items.find((i) => i.title === title);
  if (!item) throw new Error(`no alert titled ${title}`);
  return item.subject;
}

describe('subject of an inbox alert stays inside its household', () => {
  it('shows the subject of each type when the household owns it', async () => {
    const A = await subjectsOf('SUBJ-OWN');
    await alertOn(A.householdId, 'own-bill', 'Bill', A.billId);
    await alertOn(A.householdId, 'own-tx', 'Transaction', A.txId);
    await alertOn(A.householdId, 'own-charge', 'ExpectedCharge', A.chargeId);
    await alertOn(A.householdId, 'own-account', 'FinancialAccount', A.accountId);

    expect(await subjectByTitle(A.householdId, 'own-bill')).toEqual({ type: 'Bill', id: A.billId });
    expect(await subjectByTitle(A.householdId, 'own-tx')).toEqual({ type: 'Transaction', id: A.txId });
    expect(await subjectByTitle(A.householdId, 'own-charge')).toEqual({ type: 'ExpectedCharge', id: A.chargeId });
    expect(await subjectByTitle(A.householdId, 'own-account')).toEqual({ type: 'FinancialAccount', id: A.accountId });
  });

  it("hides the subject of another household's bill, transaction, charge and account", async () => {
    const A = await subjectsOf('SUBJ-ALHEIO-A');
    const B = await subjectsOf('SUBJ-ALHEIO-B');
    await alertOn(A.householdId, 'foreign-bill', 'Bill', B.billId);
    await alertOn(A.householdId, 'foreign-tx', 'Transaction', B.txId);
    await alertOn(A.householdId, 'foreign-charge', 'ExpectedCharge', B.chargeId);
    await alertOn(A.householdId, 'foreign-account', 'FinancialAccount', B.accountId);

    expect(await subjectByTitle(A.householdId, 'foreign-bill')).toBeNull();
    expect(await subjectByTitle(A.householdId, 'foreign-tx')).toBeNull();
    expect(await subjectByTitle(A.householdId, 'foreign-charge')).toBeNull();
    expect(await subjectByTitle(A.householdId, 'foreign-account')).toBeNull();
  });

  it('does not show a subject of a type it cannot verify', async () => {
    const A = await subjectsOf('SUBJ-DESCONHECIDO');
    await alertOn(A.householdId, 'unknown-type', 'Contract', newId());

    expect(await subjectByTitle(A.householdId, 'unknown-type')).toBeNull();
  });
});
