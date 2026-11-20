import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type AccountKind, type AccountType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';
import { add, toDecimal, toMoneyString } from '../shared/money';

export interface AccountBalance {
  id: string;
  name: string;
  kind: AccountKind;
  type: AccountType;
  currency: string;
  country: string | null;
  institutionName: string | null;
  /** Titular da conta; null = conta conjunta. */
  ownerMembershipId: string | null;
  /** Saldo = saldo inicial + soma dos movimentos. Sempre recalculado. */
  balance: string;
  status: string;
  sortOrder: number;
}

@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Lista contas com saldo calculado.
   *
   * O saldo NUNCA é um campo materializado que se possa dessincronizar: é
   * sempre derivado do saldo inicial mais a soma das postings.
   */
  async listWithBalances(householdId: string): Promise<AccountBalance[]> {
    const accounts = await this.prisma.financialAccount.findMany({
      where: { householdId, status: { not: 'CLOSED' } },
      include: { institution: { select: { name: true } } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    if (accounts.length === 0) return [];

    // Cross-currency transfers also leave a counterpart posting in the OTHER
    // currency on each account (so every currency closes to zero). Those legs
    // are not money in the account: only postings in the account's own
    // currency count towards its balance.
    const sums = await this.prisma.posting.groupBy({
      by: ['accountId', 'currency'],
      where: {
        accountId: { in: accounts.map((a) => a.id) },
        // Transações canceladas não contam para o saldo.
        transaction: { status: { not: 'CANCELLED' } },
      },
      _sum: { amount: true },
    });

    const currencyOf = new Map(accounts.map((a) => [a.id, a.currency]));
    const sumByAccount = new Map(
      sums
        .filter((s) => s.currency === currencyOf.get(s.accountId!))
        .map((s) => [s.accountId!, s._sum.amount ?? new Prisma.Decimal(0)]),
    );

    return accounts.map((a) => ({
      id: a.id,
      name: a.name,
      kind: a.kind,
      type: a.type,
      currency: a.currency,
      country: a.country,
      institutionName: a.institution?.name ?? null,
      ownerMembershipId: a.ownerMembershipId,
      balance: toMoneyString(
        add(a.openingBalance.toString(), (sumByAccount.get(a.id) ?? new Prisma.Decimal(0)).toString()),
      ),
      status: a.status,
      sortOrder: a.sortOrder,
    }));
  }

  /**
   * Saldos agregados por moeda.
   *
   * NUNCA soma moedas diferentes sem conversão explícita. Devolve um total por
   * moeda e deixa a consolidação para quem tiver taxas.
   */
  async totalsByCurrency(householdId: string): Promise<Record<string, string>> {
    const balances = await this.listWithBalances(householdId);
    const totals: Record<string, string> = {};
    for (const account of balances) {
      const current = totals[account.currency] ?? '0';
      totals[account.currency] = toMoneyString(add(current, account.balance));
    }
    return totals;
  }

  async findOne(householdId: string, id: string) {
    // O filtro por householdId é obrigatório. Invariante I1.
    const account = await this.prisma.financialAccount.findFirst({
      where: { id, householdId },
      include: { institution: true },
    });
    if (!account) throw new NotFoundException('Conta não encontrada.');
    return account;
  }

  /** The owner must be a member of the same household (invariant I1). */
  private async assertMembership(householdId: string, membershipId: string) {
    const membership = await this.prisma.householdMembership.findFirst({
      where: { id: membershipId, householdId },
      select: { id: true },
    });
    if (!membership) throw new NotFoundException('Membro do agregado não encontrado.');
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
      ownerMembershipId?: string | null;
      openingBalance?: string;
      openingBalanceDate?: Date;
      iban?: string;
      notes?: string;
    },
  ) {
    if (input.institutionId) {
      const institution = await this.prisma.institution.findFirst({
        where: { id: input.institutionId, householdId },
      });
      if (!institution) throw new NotFoundException('Instituição não encontrada.');
    }

    if (input.ownerMembershipId) await this.assertMembership(householdId, input.ownerMembershipId);

    const id = newId();
    const maxOrder = await this.prisma.financialAccount.aggregate({
      where: { householdId },
      _max: { sortOrder: true },
    });

    return this.prisma.$transaction(async (tx) => {
      const account = await tx.financialAccount.create({
        data: {
          id,
          householdId,
          name: input.name,
          kind: input.kind,
          type: input.type,
          currency: input.currency.toUpperCase(),
          country: input.country?.toUpperCase(),
          institutionId: input.institutionId,
          ownerMembershipId: input.ownerMembershipId ?? null,
          openingBalance: new Prisma.Decimal(toDecimal(input.openingBalance ?? '0').toString()),
          openingBalanceDate: input.openingBalanceDate ?? new Date(),
          iban: input.iban,
          notes: input.notes,
          sortOrder: (maxOrder._max.sortOrder ?? 0) + 1,
        },
      });

      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          action: 'account.created',
          entityType: 'FinancialAccount',
          entityId: id,
          changedFields: ['name', 'kind', 'type', 'currency', 'openingBalance'],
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
      status?: 'ACTIVE' | 'ARCHIVED' | 'CLOSED';
      /** undefined = unchanged; null = joint account. */
      ownerMembershipId?: string | null;
    },
  ) {
    await this.findOne(householdId, id);
    if (input.ownerMembershipId) await this.assertMembership(householdId, input.ownerMembershipId);

    return this.prisma.$transaction(async (tx) => {
      const account = await tx.financialAccount.update({
        where: { id },
        data: {
          name: input.name,
          notes: input.notes,
          status: input.status,
          ownerMembershipId: input.ownerMembershipId,
        },
      });
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          action: 'account.updated',
          entityType: 'FinancialAccount',
          entityId: id,
          changedFields: Object.keys(input),
        },
      });
      return account;
    });
  }
}
