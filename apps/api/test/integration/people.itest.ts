/** People, profiles, holders and invitations against real PostgreSQL. Synthetic data only. */
import { CredentialThrottle } from '../../src/platform/auth/credential-throttle';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { PeopleService } from '../../src/platform/people/people.service';
import { ProfileService } from '../../src/platform/people/profile.service';
import { InvitesService, hashInvite } from '../../src/platform/auth/invites.service';
import { AuthService } from '../../src/platform/auth/auth.service';
import { InstanceService } from '../../src/platform/instance/instance.service';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { PortfoliosService } from '../../src/modules/finance/investments/portfolios.service';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, cards, transactions } = connect();
vi.stubEnv('SESSION_SECRET', 'dummy-session-secret-for-integration-tests-0000');
const instance = new InstanceService(prisma);
const throttle = new CredentialThrottle();
const invites = new InvitesService(prisma, instance, throttle);
const auth = new AuthService(prisma, instance, invites, throttle);
const people = new PeopleService(prisma);
const profile = new ProfileService(prisma);
const contracts = new ContractsService(prisma);
const providers = new ProvidersService(prisma);
const recurring = new RecurringService(prisma);
const portfolios = new PortfoliosService(prisma);
const reports = new ReportsService(prisma, new ExchangeRatesService(prisma));

const PASSWORD = 'dummy-palavra-passe-de-teste';
const email = (label: string) => `${label}-${newId().slice(-12)}@exemplo.local`;
let admin: { userId: string; householdId: string };

beforeAll(async () => {
  await prisma.$connect();
  // A shared disposable database: make this run's first user the instance administrator.
  await instance.settings();
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: true } });
  admin = await auth.register({ email: email('admin'), password: PASSWORD, displayName: 'Pessoa Admin' });
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: admin.userId, registrationOpen: false } });
});
afterAll(async () => {
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: true, adminUserId: null } });
  await prisma.$disconnect();
});

const memberships = (householdId: string) => prisma.householdMembership.count({ where: { householdId } });

describe('registration creates the person behind the login', () => {
  it('links membership and person', async () => {
    const list = await people.list(admin.householdId, admin.userId);
    expect(list).toEqual([expect.objectContaining({ displayName: 'Pessoa Admin', hasLogin: true, isMe: true, role: 'OWNER' })]);
  });
});

describe('invitations', () => {
  it('lets someone join with registration closed, reusing the person without login and their history', async () => {
    const child = (await people.create(admin.householdId, { displayName: `Par ${newId().slice(-6)}` })).id;
    const account = await accounts.create(admin.householdId, {
      name: 'Conta do par',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      holderPersonId: child,
    });
    const invite = await invites.create(admin, { personId: child });
    const address = email('par');

    await expect(auth.register({ email: address, password: PASSWORD, displayName: 'Sem convite' })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    const joined = await auth.register({ email: address, password: PASSWORD, displayName: 'Nome do login', inviteToken: invite.token });

    expect(joined.householdId).toBe(admin.householdId);
    const me = await profile.get(joined.userId, joined.householdId);
    expect(me.person!.id).toBe(child);
    expect(me.role).toBe('MEMBER');
    expect((await prisma.financialAccount.findUniqueOrThrow({ where: { id: account.id } })).holderPersonId).toBe(child);
    // Visibility policy unchanged: the new member sees the whole household.
    expect((await accounts.listWithBalances(joined.householdId, { role: 'OWNER', personId: null })).some((a) => a.id === account.id)).toBe(
      true,
    );
    // No second household was created for them.
    expect(await prisma.householdMembership.count({ where: { userId: joined.userId } })).toBe(1);
  });

  it('stores only the hash, and works once, even under concurrency', async () => {
    const invite = await invites.create(admin, {});
    const row = await prisma.householdInvite.findUniqueOrThrow({ where: { id: invite.id } });
    expect(row.tokenHash).toBe(hashInvite(invite.token));
    expect(JSON.stringify(row)).not.toContain(invite.token);
    const before = await memberships(admin.householdId);

    const results = await Promise.allSettled(
      [1, 2, 3, 4].map((i) =>
        auth.register({ email: email(`race${i}`), password: PASSWORD, displayName: `Corrida ${i}`, inviteToken: invite.token }),
      ),
    );

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await memberships(admin.householdId)).toBe(before + 1);
    expect((await invites.list(admin)).items.find((i) => i.id === invite.id)!.status).toBe('ACCEPTED');
  });

  it('refuses expired, revoked, unknown and other-address invitations with the same message, creating nothing', async () => {
    const expired = await invites.create(admin, {});
    await prisma.householdInvite.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const revoked = await invites.create(admin, {});
    await invites.revoke(admin, revoked.id);
    const bound = await invites.create(admin, { email: 'certo@exemplo.local' });
    const countBefore = await prisma.user.count();

    const messages = new Set<string>();
    for (const token of [expired.token, revoked.token, bound.token, 'x'.repeat(43)]) {
      const error = await auth
        .register({ email: email('recusado'), password: PASSWORD, displayName: 'X', inviteToken: token }, `ip-${newId()}`)
        .catch((e: Error) => e);
      expect(error).toBeInstanceOf(NotFoundException);
      messages.add((error as Error).message);
    }
    expect(messages.size).toBe(1);
    expect(await prisma.user.count()).toBe(countBefore);
    // A failed attempt does not consume the address-bound invitation.
    await expect(invites.preview(bound.token, 'ip-ok')).resolves.toMatchObject({ email: 'certo@exemplo.local' });
  });

  it('rate limits repeated guessing from one address', async () => {
    const attempt = () => invites.preview('z'.repeat(43), 'ip-attacker').catch((e: { getStatus?: () => number }) => e.getStatus?.());
    const statuses: unknown[] = [];
    for (let i = 0; i < 12; i++) statuses.push(await attempt());
    expect(statuses[0]).toBe(404);
    expect(statuses.at(-1)).toBe(429);
  });

  it('can only be managed by the instance administrator, only in their own household', async () => {
    const other = await makeHousehold(prisma, 'INV-OTHER');
    const stranger = { userId: newId(), householdId: other.householdId };
    const member = { userId: newId(), householdId: admin.householdId };
    const pending = await invites.create(admin, {});
    for (const actor of [stranger, member]) {
      await expect(invites.create(actor, {})).rejects.toBeInstanceOf(ForbiddenException);
      await expect(invites.list(actor)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(invites.revoke(actor, pending.id)).rejects.toBeInstanceOf(ForbiddenException);
    }
    const foreignPerson = (await people.create(other.householdId, { displayName: 'Alheia' })).id;
    await expect(invites.create(admin, { personId: foreignPerson })).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      invites.create(admin, { personId: (await people.list(admin.householdId, admin.userId)).find((p) => p.isMe)!.id }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(invites.create(admin, { expiresInDays: 365 })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('people, holders and responsibility', () => {
  async function setup(label: string) {
    const H = await makeHousehold(prisma, label);
    const a = (await people.create(H.householdId, { displayName: 'Pessoa A', relationship: 'cônjuge' })).id;
    const b = (await people.create(H.householdId, { displayName: 'Pessoa B' })).id;
    return { ...H, a, b };
  }

  it("example of #29: contract of A, paid from B's account, counted once, filterable by role", async () => {
    const S = await setup('PPL-EX');
    const bank = await accounts.create(S.householdId, {
      name: 'Banco de B',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'BRL',
      openingBalance: '1000',
      holderPersonId: S.b,
    });
    const providerId = (await providers.create(S.householdId, { name: 'Luz Ficticia' })).id;
    await contracts.create(S.householdId, {
      providerId,
      name: 'Luz',
      currency: 'BRL',
      startDate: '2026-01-01',
      holderPersonId: S.a,
      responsiblePersonId: S.a,
    });
    const tx = await transactions.createExpense(S.householdId, {
      accountId: bank.id,
      categoryId: S.expenseCategoryId,
      amount: '200',
      currency: 'BRL',
      date: new Date('2026-11-10'),
      description: 'Luz',
    });
    const before = await prisma.posting.findMany({ where: { transactionId: tx.id }, orderBy: { id: 'asc' } });

    await transactions.setResponsible(S.householdId, tx.id, S.a);

    const [contract] = await contracts.list(S.householdId);
    expect(contract).toMatchObject({ holderPersonId: S.a, responsiblePersonId: S.a });
    const report = await reports.monthly(S.householdId, new Date('2026-11-15'), { role: 'OWNER', personId: null });
    expect(report.byCurrency).toEqual([expect.objectContaining({ currency: 'BRL', expenses: '200.000000' })]);
    expect((await transactions.list(S.householdId, { role: 'OWNER', personId: null }, { responsiblePersonId: S.a })).items).toHaveLength(1);
    expect((await transactions.list(S.householdId, { role: 'OWNER', personId: null }, { holderPersonId: S.b })).items).toHaveLength(1);
    expect((await transactions.list(S.householdId, { role: 'OWNER', personId: null }, { holderPersonId: S.a })).items).toHaveLength(0);
    expect(await prisma.posting.findMany({ where: { transactionId: tx.id }, orderBy: { id: 'asc' } })).toEqual(before);
  });

  it('keeps the previous and new holder in the audit trail, and renaming changes no link', async () => {
    const S = await setup('PPL-AUDIT');
    const account = await accounts.create(S.householdId, {
      name: 'C',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      holderPersonId: S.a,
    });
    const card = await cards.create(S.householdId, { name: 'Crédito', currency: 'EUR', closingDay: 20, dueDay: 28, holderPersonId: S.a });
    await accounts.update(S.householdId, account.id, { holderPersonId: S.b });
    await cards.update(S.householdId, card.id, { holderPersonId: S.b });

    await people.update(S.householdId, S.b, { displayName: 'Pessoa B renomeada' }, newId());

    expect(
      (await accounts.listWithBalances(S.householdId, { role: 'OWNER', personId: null })).find((x) => x.id === account.id)!.holderPersonId,
    ).toBe(S.b);
    expect((await cards.list(S.householdId, { role: 'OWNER', personId: null }))[0]!.holderPersonId).toBe(S.b);
    const reasons = (
      await prisma.auditEvent.findMany({ where: { householdId: S.householdId, reason: { startsWith: 'holderPersonId' } } })
    ).map((e) => e.reason);
    expect(reasons).toEqual([`holderPersonId: ${S.a} → ${S.b}`, `holderPersonId: ${S.a} → ${S.b}`]);
  });

  it('an archived person keeps old links but takes no new ones', async () => {
    const S = await setup('PPL-ARCH');
    const account = await accounts.create(S.householdId, {
      name: 'C',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      holderPersonId: S.a,
    });
    await people.update(S.householdId, S.a, { isActive: false }, newId());
    await expect(accounts.update(S.householdId, account.id, { name: 'Renomeada', holderPersonId: S.a })).resolves.toBeTruthy();
    await expect(
      accounts.create(S.householdId, { name: 'N', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', holderPersonId: S.a }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(people.create(S.householdId, { displayName: 'pessoa b' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('no module accepts a person of another household', async () => {
    const A = await setup('PPL-ISO-A');
    const B = await setup('PPL-ISO-B');
    const h = B.householdId;
    const account = await accounts.create(h, { name: 'C', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '10' });
    const credit = await cards.create(h, { name: 'Cr', currency: 'EUR', closingDay: 20, dueDay: 28 });
    const providerId = (await providers.create(h, { name: 'F' })).id;
    const contractId = (await contracts.create(h, { providerId, name: 'C', currency: 'EUR', startDate: '2026-01-01' })).id;
    const rule = await recurring.create(h, { name: 'R', currency: 'EUR', frequency: 'MONTHLY', startDate: new Date('2026-01-01') });
    const portfolio = await portfolios.create(h, { name: 'P' });
    const tx = await transactions.createExpense(h, {
      accountId: account.id,
      categoryId: B.expenseCategoryId,
      amount: '1',
      currency: 'EUR',
      date: new Date('2026-11-10'),
      description: 'x',
    });
    const foreign = A.a;

    const attempts = [
      () => accounts.create(h, { name: 'N', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', holderPersonId: foreign }),
      () => accounts.update(h, account.id, { holderPersonId: foreign }),
      () => cards.create(h, { name: 'N', currency: 'EUR', closingDay: 1, dueDay: 2, holderPersonId: foreign }),
      () => cards.update(h, credit.id, { holderPersonId: foreign }),
      () => contracts.create(h, { providerId, name: 'N', currency: 'EUR', startDate: '2026-01-01', holderPersonId: foreign }),
      () => contracts.update(h, contractId, { responsiblePersonId: foreign }),
      () =>
        recurring.create(h, {
          name: 'N',
          currency: 'EUR',
          frequency: 'MONTHLY',
          startDate: new Date('2026-01-01'),
          responsiblePersonId: foreign,
        }),
      () => recurring.update(h, rule.id, { responsiblePersonId: foreign }),
      () => portfolios.create(h, { name: 'N', holderPersonId: foreign }),
      () => portfolios.update(h, portfolio.id, { holderPersonId: foreign }),
      () => transactions.setResponsible(h, tx.id, foreign),
      () => transactions.setResponsible(A.householdId, tx.id, A.a),
      () => people.update(h, foreign, { displayName: 'x' }, newId()),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.financialAccount.count({ where: { holderPersonId: foreign } })).toBe(0);
    expect((await people.list(h)).some((p) => p.id === foreign)).toBe(false);
  });
});

describe('profile avatar and start pages by role', () => {
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]);

  it('stores an avatar only for its owner, checked by content, and removes it on request', async () => {
    const invite = await invites.create(admin, {});
    const owner = await auth.register({ email: email('avatar'), password: PASSWORD, displayName: 'Avatar', inviteToken: invite.token });
    const other = await auth.register({
      email: email('outro'),
      password: PASSWORD,
      displayName: 'Outro',
      inviteToken: (await invites.create(admin, {})).token,
    });

    expect(await profile.setAvatar(owner.userId, owner.householdId, PNG)).toEqual({ hasAvatar: true });
    expect((await profile.get(owner.userId, owner.householdId)).hasAvatar).toBe(true);
    expect((await profile.get(other.userId, other.householdId)).hasAvatar).toBe(false);
    expect(await profile.avatar(owner.userId)).toEqual({ mimeType: 'image/png', bytes: PNG });
    await expect(profile.avatar(other.userId)).rejects.toBeInstanceOf(NotFoundException);

    await expect(profile.setAvatar(owner.userId, owner.householdId, Buffer.from('%PDF-1.4'))).rejects.toBeInstanceOf(BadRequestException);
    expect((await profile.get(owner.userId, owner.householdId)).hasAvatar).toBe(true);

    expect(await profile.clearAvatar(owner.userId, owner.householdId)).toEqual({ hasAvatar: false });
    expect((await profile.get(owner.userId, owner.householdId)).hasAvatar).toBe(false);
  });

  it('offers and accepts an import start page only to members who can write', async () => {
    const viewer = await auth.register({
      email: email('leitor'),
      password: PASSWORD,
      displayName: 'Leitor',
      inviteToken: (await invites.create(admin, { role: 'VIEWER' })).token,
    });
    const member = await auth.register({
      email: email('membro'),
      password: PASSWORD,
      displayName: 'Membro',
      inviteToken: (await invites.create(admin, {})).token,
    });

    expect((await profile.get(viewer.userId, viewer.householdId)).startPages).not.toContain('/importar');
    expect((await profile.get(member.userId, member.householdId)).startPages).toContain('/importar');
    await expect(profile.update(viewer.userId, viewer.householdId, { preferences: { startPage: '/importar' } })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await profile.update(member.userId, member.householdId, { preferences: { startPage: '/importar' } });
    expect((await profile.get(member.userId, member.householdId)).preferences.startPage).toBe('/importar');
  });

  it('keeps hidden menu modules per person, even inside the same household', async () => {
    const reader = await auth.register({
      email: email('menu-leitor'),
      password: PASSWORD,
      displayName: 'Menu Leitor',
      inviteToken: (await invites.create(admin, { role: 'VIEWER' })).token,
    });
    const writer = await auth.register({
      email: email('menu-membro'),
      password: PASSWORD,
      displayName: 'Menu Membro',
      inviteToken: (await invites.create(admin, {})).token,
    });

    // A read-only person may hide modules: it changes what they see, never what they can do.
    await profile.update(reader.userId, reader.householdId, { preferences: { hiddenModules: ['cards', 'rates', 'cards'] } });
    expect((await profile.get(reader.userId, reader.householdId)).preferences.hiddenModules).toEqual(['cards', 'rates']);
    expect((await profile.get(writer.userId, writer.householdId)).preferences.hiddenModules).toEqual([]);

    // An omitted field keeps the list untouched.
    await profile.update(reader.userId, reader.householdId, { displayName: 'Menu Leitor' });
    expect((await profile.get(reader.userId, reader.householdId)).preferences.hiddenModules).toEqual(['cards', 'rates']);

    await profile.update(reader.userId, reader.householdId, { preferences: { hiddenModules: [] } });
    expect((await profile.get(reader.userId, reader.householdId)).preferences.hiddenModules).toEqual([]);
  });
});

describe('profile and preferences', () => {
  it('belong to each user alone; renaming follows the person; preferences change no money', async () => {
    const invite = await invites.create(admin, {});
    const joined = await auth.register({
      email: email('perfil'),
      password: PASSWORD,
      displayName: `Perfil ${newId().slice(-6)}`,
      inviteToken: invite.token,
    });
    const household = await prisma.household.findUniqueOrThrow({ where: { id: admin.householdId } });

    await profile.update(joined.userId, joined.householdId, {
      displayName: `Novo ${newId().slice(-6)}`,
      preferences: { language: 'pt-BR', currency: 'brl', timezone: 'America/Sao_Paulo', country: 'br', startPage: '/calendario' },
    });
    const mine = await profile.get(joined.userId, joined.householdId);
    const theirs = await profile.get(admin.userId, admin.householdId);

    expect(mine.preferences).toEqual({
      language: 'pt-BR',
      currency: 'BRL',
      timezone: 'America/Sao_Paulo',
      country: 'BR',
      startPage: '/calendario',
      hiddenModules: [],
      theme: null,
    });
    expect(mine.person!.displayName).toBe(mine.user.displayName);
    expect(theirs.preferences.startPage).toBeNull();

    // The theme is each user's own: choosing one changes nobody else's, and clearing it leaves none.
    await profile.update(joined.userId, joined.householdId, { preferences: { theme: 'dark' } });
    expect((await profile.get(joined.userId, joined.householdId)).preferences.theme).toBe('dark');
    expect((await profile.get(admin.userId, admin.householdId)).preferences.theme).toBeNull();
    await profile.update(joined.userId, joined.householdId, { preferences: { theme: null } });
    expect((await profile.get(joined.userId, joined.householdId)).preferences.theme).toBeNull();
    expect(await prisma.household.findUniqueOrThrow({ where: { id: admin.householdId } })).toEqual(household);
    await expect(profile.update(joined.userId, joined.householdId, { preferences: { timezone: 'Marte/Olympus' } })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await profile.update(joined.userId, joined.householdId, { preferences: { startPage: null } });
    expect((await profile.get(joined.userId, joined.householdId)).preferences).toMatchObject({ startPage: null, language: 'pt-BR' });
    // The OWNER (admin) cannot rename a person who has a login; the refusal depends on the login, not on the actor's role.
    await expect(people.update(admin.householdId, mine.person!.id, { displayName: 'Outro nome' }, admin.userId)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(people.update(admin.householdId, mine.person!.id, { isActive: false }, admin.userId)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
