/** Regressions for the second independent review (26/11/2026). Synthetic data only. */
import { CredentialThrottle } from '../../src/platform/auth/credential-throttle';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { BenefitCardsService } from '../../src/modules/finance/benefit-cards/benefit-cards.service';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';
import { FilesystemStorage } from '../../src/platform/storage/filesystem-storage';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { BillsService } from '../../src/modules/finance/bills/bills.service';
import { InvitesService } from '../../src/platform/auth/invites.service';
import { AuthService } from '../../src/platform/auth/auth.service';
import { InstanceService } from '../../src/platform/instance/instance.service';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, transactions, cards } = connect();
vi.stubEnv('SESSION_SECRET', 'dummy-session-secret-for-integration-tests-0000');
const benefits = new BenefitCardsService(prisma, ledger, accounts);
const imports = new ImportsService(prisma, ledger, new FilesystemStorage(mkdtempSync(join(tmpdir(), 'review2-it-'))), cards, transactions);
const calendar = new CalendarService(prisma);
const recurring = new RecurringService(prisma);
const providers = new ProvidersService(prisma);
const contracts = new ContractsService(prisma);
const audit = new ContractAuditService(prisma);
const bills = new BillsService(prisma);
const instance = new InstanceService(prisma);
const throttle = new CredentialThrottle();
const invites = new InvitesService(prisma, instance, throttle);
const auth = new AuthService(prisma, instance, invites, throttle);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const balance = async (h: string, id: string) =>
  (await accounts.listWithBalances(h, { role: 'OWNER', personId: null })).find((a) => a.id === id)!.balance;
const benefitCard = async (h: string, opening = '100') =>
  (
    await benefits.create(h, {
      name: `C ${newId().slice(-6)}`,
      currency: 'EUR',
      openingBalance: opening,
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
const upload = (h: string, accountId: string, lines: string[], extra: Record<string, string> = {}) =>
  imports.createBatch(h, {
    accountId,
    filename: 'e.csv',
    content: [lines[0]!, ...lines.slice(1)].join('\n'),
    mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.', ...extra },
  });
type Preview = Awaited<ReturnType<typeof upload>>;
const confirmAll = (h: string, p: Preview, categoryId: string, extra: Record<string, unknown> = {}) =>
  imports.confirm(
    h,
    p.batchId,
    p.records.map((r) =>
      r.amount!.startsWith('-') ? { recordId: r.id, categoryId, ...extra } : { recordId: r.id, benefitKind: 'TOP_UP' as const, ...extra },
    ),
  );
const HEADER = 'date;description;amount';

describe('import dedup', () => {
  it('1. a cancelled imported line can be imported again', async () => {
    const H = await makeHousehold(prisma, 'R2-CANCEL');
    const card = await benefitCard(H.householdId);
    const lines = [HEADER, '2026-11-05;Mercado;-10.00'];
    await confirmAll(H.householdId, await upload(H.householdId, card, lines), H.expenseCategoryId);
    const tx = await prisma.transaction.findFirstOrThrow({ where: { householdId: H.householdId, description: 'Mercado' } });
    await transactions.cancel(H.householdId, tx.id, 'categoria errada');

    const again = await upload(H.householdId, card, lines);

    expect(again.records[0]!.verdict).toBe('NEW');
    expect(await confirmAll(H.householdId, again, H.expenseCategoryId)).toMatchObject({ imported: 1 });
    expect(await balance(H.householdId, card)).toBe('90.000000');
  });

  it('2a. a differently formatted amount of the same line is still the same line', async () => {
    const H = await makeHousehold(prisma, 'R2-FORMAT');
    const card = await benefitCard(H.householdId);
    await confirmAll(H.householdId, await upload(H.householdId, card, [HEADER, '2026-11-05;Carregamento;120.00']), H.expenseCategoryId);
    for (const amount of ['120.0', '120', '120.0000']) {
      await confirmAll(
        H.householdId,
        await upload(H.householdId, card, [HEADER, `2026-11-05;  CARREGAMENTO ;${amount}`]),
        H.expenseCategoryId,
      );
    }
    expect(await balance(H.householdId, card)).toBe('220.000000');
  });

  it('2b. adding or removing the bank id column does not import the same lines twice', async () => {
    const H = await makeHousehold(prisma, 'R2-EXTID');
    const card = await benefitCard(H.householdId);
    const withId = ['date;description;amount;id', '2026-11-05;Mercado;-10.00;ABC1'];
    await confirmAll(H.householdId, await upload(H.householdId, card, withId), H.expenseCategoryId);
    await confirmAll(H.householdId, await upload(H.householdId, card, withId, { externalId: 'id' }), H.expenseCategoryId);
    await confirmAll(H.householdId, await upload(H.householdId, card, [HEADER, '2026-11-05;Mercado;-10.00']), H.expenseCategoryId);
    expect(await balance(H.householdId, card)).toBe('90.000000');
  });

  it('4. one bad line does not leave the batch half done and unreported', async () => {
    const H = await makeHousehold(prisma, 'R2-PARTIAL');
    const card = await benefitCard(H.householdId);
    const purchase = await benefits.purchase(H.householdId, card, {
      amount: '5',
      categoryId: H.expenseCategoryId,
      date: day('2026-11-10'),
      description: 'c',
    });
    const p = await upload(H.householdId, card, [
      HEADER,
      '2026-11-05;Mercado;-10.00',
      '2026-11-11;Estorno grande;50.00',
      '2026-11-12;Padaria;-2.00',
    ]);
    const [a, bad, c] = p.records;

    const result = await imports.confirm(H.householdId, p.batchId, [
      { recordId: a!.id, categoryId: H.expenseCategoryId },
      { recordId: bad!.id, benefitKind: 'REVERSAL', reversalOfTransactionId: purchase.id },
      { recordId: c!.id, categoryId: H.expenseCategoryId },
    ]);

    expect(result).toMatchObject({
      imported: 2,
      skipped: 1,
      errors: [expect.objectContaining({ recordId: bad!.id, message: expect.stringContaining('excede') })],
    });
    const batch = await prisma.importBatch.findUniqueOrThrow({ where: { id: p.batchId } });
    expect([batch.status, batch.importedRecords]).toEqual(['PREVIEWED', 2]); // the failed line can be retried
    expect(await prisma.auditEvent.count({ where: { householdId: H.householdId, entityId: p.batchId, action: 'import.confirmed' } })).toBe(
      1,
    );
  });

  it('8. a genuinely separate identical movement can be declared as such, and is audited', async () => {
    const H = await makeHousehold(prisma, 'R2-COFFEE');
    const card = await benefitCard(H.householdId);
    const coffee = [HEADER, '2026-11-06;Cafe;-2.50'];
    await confirmAll(H.householdId, await upload(H.householdId, card, coffee), H.expenseCategoryId);
    const later = await upload(H.householdId, card, coffee);
    expect(await confirmAll(H.householdId, later, H.expenseCategoryId)).toMatchObject({ imported: 0 });

    const declared = await upload(H.householdId, card, coffee);
    expect(await confirmAll(H.householdId, declared, H.expenseCategoryId, { separateMovement: true })).toMatchObject({ imported: 1 });
    expect(await balance(H.householdId, card)).toBe('95.000000');
    expect(await prisma.auditEvent.count({ where: { householdId: H.householdId, action: 'import.duplicate_overridden' } })).toBe(1);
  });
});

describe('invitations', () => {
  it('5 and 9. guessing tokens or probing e-mails through registration is rate limited', async () => {
    await instance.settings();
    await prisma.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: true } });
    const admin = await auth.register({
      email: `r2-${newId()}@exemplo.local`,
      password: 'dummy-palavra-passe-longa',
      displayName: 'Admin R2',
    });
    await prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: admin.userId, registrationOpen: false } });
    try {
      const status = (e: { getStatus?: () => number }) => e.getStatus?.();
      const guess = (ip: string) =>
        auth
          .register(
            { email: `g-${newId()}@exemplo.local`, password: 'dummy-palavra-passe-longa', displayName: 'X', inviteToken: 'q'.repeat(43) },
            ip,
          )
          .then(() => 201, status);
      const guesses: unknown[] = [];
      for (let i = 0; i < 10; i++) guesses.push(await guess('ip-guess'));
      expect(guesses[0]).toBe(404);
      expect(guesses.at(-1)).toBe(429);

      const invite = await invites.create(admin, {});
      const taken = (await prisma.user.findUniqueOrThrow({ where: { id: admin.userId } })).email;
      const probes: unknown[] = [];
      for (let i = 0; i < 10; i++) {
        probes.push(
          await auth
            .register({ email: taken, password: 'dummy-palavra-passe-longa', displayName: 'X', inviteToken: invite.token }, 'ip-probe')
            .then(() => 201, status),
        );
      }
      // D-02: a taken e-mail gets the generic refusal (400), counted by the throttle like any probe.
      expect(probes[0]).toBe(400);
      expect(probes.at(-1)).toBe(429);
    } finally {
      await prisma.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: true, adminUserId: null } });
    }
  });
});

describe('calendar', () => {
  const read = (h: string, from: string, to: string) =>
    calendar.events(h, { from: day(from), to: day(to) }, new Date('2026-11-26T12:00:00Z'), { role: 'OWNER', personId: null });

  it('6. an event moved to a month before its start is found there', async () => {
    const H = await makeHousehold(prisma, 'R2-MOVE');
    const { id } = await calendar.createManual(H.householdId, { title: 'Seguro', startDate: day('2026-12-05') });
    await calendar.setOccurrence(H.householdId, id, day('2026-12-05'), { movedTo: day('2026-11-28') });
    expect((await read(H.householdId, '2026-11-01', '2026-11-30')).events.map((e) => e.date)).toEqual(['2026-11-28']);
    expect((await read(H.householdId, '2026-12-01', '2026-12-31')).events).toEqual([]);
  });

  it('7a. an expected charge can be matched to its payment from the calendar, with checks', async () => {
    const H = await makeHousehold(prisma, 'R2-MATCH');
    const bank = (
      await accounts.create(H.householdId, { name: 'B', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000' })
    ).id;
    const rule = await recurring.create(H.householdId, {
      name: 'Renda',
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: new Date(Date.UTC(2099, 0, 5)),
      expectedAmount: '500',
    });
    const event = (
      await calendar.events(H.householdId, { from: day('2099-01-01'), to: day('2099-01-31') }, new Date(), {
        role: 'OWNER',
        personId: null,
      })
    ).events[0]!;
    expect(event.expectedChargeId).toBeTruthy();
    const pay = async (currency: string, accountId: string) =>
      (
        await transactions.createExpense(H.householdId, {
          accountId,
          categoryId: H.expenseCategoryId,
          amount: '500',
          currency,
          date: day('2099-01-05'),
          description: 'renda',
        })
      ).id;
    const brl = (
      await accounts.create(H.householdId, { name: 'R', kind: 'ASSET', type: 'CHECKING', currency: 'BRL', openingBalance: '1000' })
    ).id;

    await expect(recurring.matchCharge(H.householdId, event.expectedChargeId!, await pay('BRL', brl))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    const paid = await pay('EUR', bank);
    await recurring.matchCharge(H.householdId, event.expectedChargeId!, paid);
    await expect(recurring.matchCharge(H.householdId, event.expectedChargeId!, await pay('EUR', bank))).rejects.toThrow();

    expect(
      (
        await calendar.events(H.householdId, { from: day('2099-01-01'), to: day('2099-01-31') }, new Date(), {
          role: 'OWNER',
          personId: null,
        })
      ).events[0],
    ).toMatchObject({ status: 'PAID' });
    expect(rule.id).toBeTruthy();
  });

  it('7b. one bill replaces one expected charge of the contract, not one per rule', async () => {
    const H = await makeHousehold(prisma, 'R2-TWORULES');
    const providerId = (await providers.create(H.householdId, { name: 'P' })).id;
    const contractId = (await contracts.create(H.householdId, { providerId, name: 'C', currency: 'EUR', startDate: '2026-01-01' })).id;
    for (const [name, amount] of [
      ['Serviço', '40'],
      ['Equipamento', '5'],
    ] as const) {
      await recurring.create(H.householdId, {
        name,
        currency: 'EUR',
        frequency: 'MONTHLY',
        startDate: day('2026-12-08'),
        expectedAmount: amount,
        contractId,
      });
    }
    await bills.create(H.householdId, {
      providerId,
      contractId,
      currency: 'EUR',
      totalAmount: '40',
      periodStart: day('2026-11-01'),
      periodEnd: day('2026-11-30'),
      issueDate: day('2026-12-01'),
      dueDate: day('2026-12-08'),
    });

    const events = (await read(H.householdId, '2026-12-01', '2026-12-31')).events;

    expect(events.map((e) => e.source).sort()).toEqual(['BILL', 'RECURRING']);
  });
});

describe('contract audit inputs', () => {
  async function setup(label: string) {
    const H = await makeHousehold(prisma, label);
    const bank = (
      await accounts.create(H.householdId, { name: 'B', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000' })
    ).id;
    const providerId = (await providers.create(H.householdId, { name: 'P' })).id;
    const bill = (
      await bills.create(H.householdId, {
        providerId,
        currency: 'EUR',
        totalAmount: '100',
        periodStart: day('2026-10-01'),
        periodEnd: day('2026-10-31'),
        issueDate: day('2026-11-01'),
        dueDate: day('2026-11-25'),
      })
    ).id;
    const debit = (
      await transactions.createExpense(H.householdId, {
        accountId: bank,
        categoryId: H.expenseCategoryId,
        amount: '40',
        currency: 'EUR',
        date: day('2026-11-20'),
        description: 'x',
      })
    ).id;
    await audit.linkPayment(H.householdId, bill, debit);
    return { ...H, bill, debit };
  }

  it('11. "overdue" uses the household date', async () => {
    const S = await setup('R2-TZ');
    await prisma.household.update({ where: { id: S.householdId }, data: { timezone: 'America/Sao_Paulo' } });
    const onDueDayEvening = new Date('2026-11-26T01:30:00Z'); // 25/11 in São Paulo
    expect((await audit.auditBill(S.householdId, S.bill, false, onDueDayEvening)).status).toBe('PARTIALLY_PAID');
    expect((await audit.auditBill(S.householdId, S.bill, false, new Date('2026-11-26T12:00:00Z'))).status).toBe('DIVERGENT');
  });
});
