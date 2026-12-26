import { householdToday } from '../../../shared/household-today';
import { visibleAccountsWhere, type Viewer } from '../../../platform/visibility/holder-visibility';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type AccountKind, type AccountType } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import { assertPerson } from '../../../platform/people/assert-person';
import { likeLiteral } from '../../../shared/like';
import { add, toDecimal, toMoneyString } from '../../../shared/money';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';
import { COUNTED_STATUS } from '../ledger/counted-movements';

export interface AccountBalance {
  id: string;
  name: string;
  kind: AccountKind;
  type: AccountType;
  currency: string;
  country: string | null;
  institutionName: string | null;
  /** Saldo de hoje: só movimentos com data até hoje (no fuso do agregado). */
  currentBalance: string;
  /** Saldo inicial; editável apenas se hasMovements for false. */
  openingBalance: string;
  hasMovements: boolean;
  /** Titular (pessoa, com ou sem login); null = partilhada. */
  holderPersonId: string | null;
  /** Saldo projetado: inclui movimentos com data futura já registados. */
  balance: string;
  status: string;
  notes: string | null;
  sortOrder: number;
  /** Version for optimistic concurrency control (stale form detection). */
  updatedAt: Date;
}

/**
 * What each side of the balance sheet may hold (FIN-024). Neither field can be edited later, so a
 * checking account created as a liability could never pay a card statement.
 */
const TYPES_BY_KIND: Record<AccountKind, readonly AccountType[]> = {
  ASSET: ['CHECKING', 'SAVINGS', 'CASH', 'WALLET', 'DIGITAL', 'OTHER', 'MEAL_BENEFIT'],
  LIABILITY: ['CREDIT_CARD', 'LOAN', 'MORTGAGE', 'OTHER'],
};

@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Lista contas com saldo calculado.
   *
   * O saldo NUNCA é um campo materializado que se possa dessincronizar: é
   * sempre derivado do saldo inicial mais a soma das postings.
   */
  async listWithBalances(householdId: string, viewer: Viewer): Promise<AccountBalance[]> {
    const accounts = await this.prisma.financialAccount.findMany({
      where: { householdId, status: { not: 'CLOSED' }, ...visibleAccountsWhere(viewer) },
      include: { institution: { select: { name: true } } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    if (accounts.length === 0) return [];

    const today = await householdToday(this.prisma, householdId);
    // Cross-currency transfers also leave a counterpart posting in the OTHER
    // currency on each account (so every currency closes to zero). Those legs
    // are not money in the account: only postings in the account's own
    // currency count towards its balance.
    const sumsUpTo = (date?: { lte: Date }) =>
      this.prisma.posting.groupBy({
        by: ['accountId', 'currency'],
        where: {
          accountId: { in: accounts.map((a) => a.id) },
          // Transações canceladas não contam para o saldo.
          transaction: { status: COUNTED_STATUS, ...(date ? { date } : {}) },
        },
        _sum: { amount: true },
      });
    const [sums, currentSums] = await Promise.all([sumsUpTo(), sumsUpTo({ lte: today })]);

    const withMovements = new Set(
      (
        await this.prisma.posting.groupBy({
          by: ['accountId'],
          where: { accountId: { in: accounts.map((a) => a.id) } },
        })
      ).map((r) => r.accountId),
    );

    const currencyOf = new Map(accounts.map((a) => [a.id, a.currency]));
    const ownCurrencySums = (rows: typeof sums) =>
      new Map(
        rows.filter((s) => s.currency === currencyOf.get(s.accountId!)).map((s) => [s.accountId!, s._sum.amount ?? new Prisma.Decimal(0)]),
      );
    const sumByAccount = ownCurrencySums(sums);
    const currentSumByAccount = ownCurrencySums(currentSums);

    // FIN-47: the opening balance counts from the opening date, as on the dashboard and in the
    // reports: an account opened by today, or already with postings up to today.
    const movedByToday = new Set(currentSums.map((s) => s.accountId));
    const countsByToday = (a: (typeof accounts)[number]) => a.openingBalanceDate.getTime() <= today.getTime() || movedByToday.has(a.id);

    return accounts.map((a) => ({
      id: a.id,
      name: a.name,
      kind: a.kind,
      type: a.type,
      currency: a.currency,
      country: a.country,
      institutionName: a.institution?.name ?? null,
      openingBalance: toMoneyString(a.openingBalance.toString()),
      hasMovements: withMovements.has(a.id),
      holderPersonId: a.holderPersonId,
      balance: toMoneyString(add(a.openingBalance.toString(), (sumByAccount.get(a.id) ?? new Prisma.Decimal(0)).toString())),
      currentBalance: toMoneyString(
        add(countsByToday(a) ? a.openingBalance.toString() : '0', (currentSumByAccount.get(a.id) ?? new Prisma.Decimal(0)).toString()),
      ),
      status: a.status,
      notes: a.notes,
      sortOrder: a.sortOrder,
      updatedAt: a.updatedAt,
    }));
  }

  /**
   * Saldos agregados por moeda.
   *
   * NUNCA soma moedas diferentes sem conversão explícita. Devolve um total por
   * moeda e deixa a consolidação para quem tiver taxas.
   */
  async totalsByCurrency(householdId: string, viewer: Viewer): Promise<Record<string, string>> {
    const balances = await this.listWithBalances(householdId, viewer);
    const totals: Record<string, string> = {};
    for (const account of balances) {
      // Restricted benefit value is never part of the money totals (ADR-0017).
      if (account.type === 'MEAL_BENEFIT') continue;
      const current = totals[account.currency] ?? '0';
      totals[account.currency] = toMoneyString(add(current, account.currentBalance));
    }
    return totals;
  }

  /** Conta visível ao utilizador. Oculta = 404, sem revelar que existe (ADR-0050). */
  async findVisible(householdId: string, id: string, viewer: Viewer) {
    const account = await this.prisma.financialAccount.findFirst({
      where: { id, householdId, ...visibleAccountsWhere(viewer) },
      include: { institution: true },
    });
    if (!account) throw new NotFoundException({ messageCode: 'ACCOUNT_NOT_FOUND' });
    return account;
  }

  /** Verificação antes de escrever: a mesma regra de leitura. */
  async assertVisible(householdId: string, id: string, viewer: Viewer): Promise<void> {
    await this.findVisible(householdId, id, viewer);
  }

  async findOne(householdId: string, id: string) {
    // O filtro por householdId é obrigatório. Invariante I1.
    const account = await this.prisma.financialAccount.findFirst({
      where: { id, householdId },
      include: { institution: true },
    });
    if (!account) throw new NotFoundException({ messageCode: 'ACCOUNT_NOT_FOUND' });
    return account;
  }

  /** Encontra a instituição pelo nome (sem distinguir maiúsculas) ou cria-a no agregado. */
  private async resolveInstitution(
    tx: Prisma.TransactionClient,
    householdId: string,
    name: string,
    country: string | null | undefined,
  ): Promise<string> {
    const trimmed = name.trim();
    const found = await tx.institution.findFirst({
      where: { householdId, name: { equals: likeLiteral(trimmed), mode: 'insensitive' } },
      select: { id: true },
    });
    if (found) return found.id;
    const id = newId();
    // 'ZZ' é o código ISO reservado para "desconhecido".
    await tx.institution.create({ data: { id, householdId, name: trimmed, country: (country ?? 'ZZ').toUpperCase() } });
    return id;
  }

  async create(
    householdId: string,
    input: {
      name: string;
      kind: AccountKind;
      type: AccountType;
      currency: string;
      country?: string;
      institutionId?: string;
      institutionName?: string;
      holderPersonId?: string | null;
      openingBalance?: string;
      openingBalanceDate?: Date;
      iban?: string;
      notes?: string;
      extraIdentifiers?: Prisma.InputJsonObject;
    },
    actorId?: string,
  ) {
    if (!input.name.trim()) {
      throw new BadRequestException({ messageCode: 'ACCOUNT_NAME_EMPTY' });
    }
    // A credit card account only exists behind a card: alone it has no statements
    // and cannot be paid or edited.
    if (input.type === 'CREDIT_CARD') {
      throw new BadRequestException({ messageCode: 'ACCOUNT_CREDIT_CARD_CREATE_ON_CARDS_PAGE' });
    }
    if (!TYPES_BY_KIND[input.kind].includes(input.type)) {
      throw new BadRequestException({ messageCode: 'ACCOUNT_KIND_TYPE_MISMATCH' });
    }
    // The body allows null here, which means the same as leaving it out.
    if (input.openingBalance) {
      assertCurrencyPrecision(input.openingBalance, input.currency, 'openingBalance');
    }
    if (input.institutionId) {
      const institution = await this.prisma.institution.findFirst({
        where: { id: input.institutionId, householdId },
      });
      if (!institution) throw new NotFoundException({ messageCode: 'ACCOUNT_INSTITUTION_NOT_FOUND' });
    }

    if (input.holderPersonId) await assertPerson(this.prisma, householdId, input.holderPersonId);

    const id = newId();
    const maxOrder = await this.prisma.financialAccount.aggregate({
      where: { householdId },
      _max: { sortOrder: true },
    });

    return this.prisma.$transaction(async (tx) => {
      const institutionId = input.institutionName?.trim()
        ? await this.resolveInstitution(tx, householdId, input.institutionName, input.country)
        : input.institutionId;
      const account = await tx.financialAccount.create({
        data: {
          id,
          householdId,
          name: input.name,
          kind: input.kind,
          type: input.type,
          currency: input.currency.toUpperCase(),
          country: input.country?.toUpperCase(),
          institutionId,
          holderPersonId: input.holderPersonId ?? null,
          openingBalance: new Prisma.Decimal(toDecimal(input.openingBalance ?? '0').toString()),
          openingBalanceDate: input.openingBalanceDate ?? (await householdToday(tx, householdId)),
          iban: input.iban,
          notes: input.notes,
          extraIdentifiers: input.extraIdentifiers,
          sortOrder: (maxOrder._max.sortOrder ?? 0) + 1,
        },
        include: { institution: true },
      });

      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'account.created',
          entityType: 'FinancialAccount',
          entityId: id,
          changedFields: ['name', 'kind', 'type', 'currency', 'openingBalance'],
          changes: auditChanges(null, account, [
            'name',
            'kind',
            'type',
            'currency',
            'openingBalance',
            'openingBalanceDate',
            'holderPersonId',
            'iban',
          ]),
        },
      });

      return account;
    });
  }

  async update(
    householdId: string,
    id: string,
    input: {
      name?: string;
      notes?: string;
      iban?: string | null;
      institutionId?: string | null;
      /** undefined = unchanged; null = remove. */
      institutionName?: string | null;
      /** Só enquanto a conta não tem movimentos. */
      openingBalance?: string;
      /** undefined = unchanged; null = shared by the household. */
      holderPersonId?: string | null;
      /** Replaces the whole object; used by the module that owns these keys. */
      extraIdentifiers?: Prisma.InputJsonObject;
      /** Expected updatedAt timestamp for optimistic concurrency control. */
      expectedUpdatedAt?: string;
    },
    actorId?: string,
  ) {
    const existing = await this.findOne(householdId, id);

    // The version is compared exactly, under the row lock below. Both instants come from the
    // same server, so there is no clock drift to tolerate. An unreadable version is refused.
    const expectedUpdatedAt = input.expectedUpdatedAt === undefined ? undefined : new Date(input.expectedUpdatedAt);
    if (expectedUpdatedAt !== undefined && Number.isNaN(expectedUpdatedAt.getTime())) {
      throw new BadRequestException({ messageCode: 'ACCOUNT_EXPECTED_UPDATED_AT_INVALID' });
    }
    // O cartão é editado pelo seu próprio módulo: o nome da conta acompanha-o.
    if (existing.type === 'CREDIT_CARD') {
      throw new BadRequestException({ messageCode: 'ACCOUNT_CARD_EDIT_ON_CARDS_PAGE' });
    }
    if (input.holderPersonId) {
      await assertPerson(this.prisma, householdId, input.holderPersonId, existing.holderPersonId);
    }
    if (input.institutionId) {
      const institution = await this.prisma.institution.findFirst({
        where: { id: input.institutionId, householdId },
        select: { id: true },
      });
      if (!institution) throw new NotFoundException({ messageCode: 'ACCOUNT_INSTITUTION_NOT_FOUND' });
    }

    if (input.name !== undefined && !input.name.trim()) {
      throw new BadRequestException({ messageCode: 'ACCOUNT_NAME_EMPTY' });
    }

    if (input.openingBalance !== undefined) {
      assertCurrencyPrecision(input.openingBalance, existing.currency, 'openingBalance', existing.openingBalance.toString());
    }

    // Moeda e tipo não se editam; o saldo inicial só sem movimentos: senão reescrevia o histórico.
    const data = {
      name: input.name?.trim(),
      notes: input.notes,
      iban: input.iban,
      institutionId: input.institutionId,
      holderPersonId: input.holderPersonId,
      extraIdentifiers: input.extraIdentifiers,
      openingBalance: input.openingBalance === undefined ? undefined : new Prisma.Decimal(toDecimal(input.openingBalance).toString()),
    };

    return this.prisma.$transaction(async (tx) => {
      // Lock first, then read: the audit says what this change did, even against another.
      await tx.$queryRaw`SELECT id FROM finance.financial_accounts WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR NO KEY UPDATE`;
      if (expectedUpdatedAt !== undefined) {
        const current = await tx.financialAccount.findFirst({ where: { id, householdId }, select: { updatedAt: true } });
        if (!current) throw new NotFoundException({ messageCode: 'ACCOUNT_NOT_FOUND' });
        if (current.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
          throw new ConflictException({ messageCode: 'ACCOUNT_CHANGED_IN_OTHER_TAB' });
        }
      }
      if (input.openingBalance !== undefined) {
        // Conflicts with the FOR SHARE that every movement takes on its accounts: one
        // being written commits before the count, a later one waits for this change.
        const movements = await tx.posting.count({ where: { accountId: id } });
        if (movements > 0) {
          throw new BadRequestException({ messageCode: 'ACCOUNT_OPENING_BALANCE_LOCKED' });
        }
      }
      if (input.institutionName !== undefined) {
        data.institutionId =
          input.institutionName === null || !input.institutionName.trim()
            ? null
            : await this.resolveInstitution(tx, householdId, input.institutionName, existing.country);
      }
      const changedFields = Object.entries(data)
        .filter(([, v]) => v !== undefined)
        .map(([k]) => k);
      const before = await tx.financialAccount.findFirst({ where: { id, householdId } });
      const account = await tx.financialAccount.update({ where: { id }, data, include: { institution: true } });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'account.updated',
          entityType: 'FinancialAccount',
          entityId: id,
          changedFields,
          changes: auditChanges(before, data, changedFields),
          // A change of holder keeps both ids, so ownership history can be rebuilt.
          reason:
            input.holderPersonId !== undefined && input.holderPersonId !== existing.holderPersonId
              ? `holderPersonId: ${existing.holderPersonId ?? 'shared'} → ${input.holderPersonId ?? 'shared'}`
              : undefined,
        },
      });
      return account;
    });
  }

  /** Arquiva: deixa de aceitar movimentos; saldo, movimentos e histórico ficam intactos. */
  archive(householdId: string, id: string, actorId?: string) {
    return this.changeStatus(householdId, id, 'ACTIVE', 'ARCHIVED', 'account.archived', actorId);
  }

  reactivate(householdId: string, id: string, actorId?: string) {
    return this.changeStatus(householdId, id, 'ARCHIVED', 'ACTIVE', 'account.reactivated', actorId);
  }

  private async changeStatus(
    householdId: string,
    id: string,
    from: 'ACTIVE' | 'ARCHIVED',
    to: 'ACTIVE' | 'ARCHIVED',
    action: string,
    actorId?: string,
  ) {
    const account = await this.findOne(householdId, id);
    if (account.type === 'CREDIT_CARD') {
      throw new BadRequestException({ messageCode: 'ACCOUNT_CARD_ARCHIVE_ON_CARD' });
    }
    if (account.status !== from) {
      throw new BadRequestException(
        to === 'ARCHIVED' ? { messageCode: 'ACCOUNT_ARCHIVE_ONLY_ACTIVE' } : { messageCode: 'ACCOUNT_REACTIVATE_ONLY_ARCHIVED' },
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // Condição no WHERE: dois pedidos em simultâneo não duplicam a auditoria.
      const { count } = await tx.financialAccount.updateMany({
        where: { id, householdId, status: from },
        data: { status: to },
      });
      if (count !== 1) throw new ConflictException({ messageCode: 'ACCOUNT_CHANGED_CONCURRENTLY' });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action,
          entityType: 'FinancialAccount',
          entityId: id,
          changedFields: ['status'],
          changes: auditChanges({ status: from }, { status: to }, ['status']),
        },
      });
      return { id, status: to };
    });
  }
}
