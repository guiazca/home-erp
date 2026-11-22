import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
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
  notes: string | null;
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
      notes: a.notes,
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
      iban?: string | null;
      institutionId?: string | null;
      /** undefined = unchanged; null = joint account. */
      ownerMembershipId?: string | null;
    },
  ) {
    const existing = await this.findOne(householdId, id);
    // O cartão é editado pelo seu próprio módulo: o nome da conta acompanha-o.
    if (existing.type === 'CREDIT_CARD') {
      throw new BadRequestException('A conta de um cartão edita-se na página de cartões.');
    }
    if (input.ownerMembershipId) await this.assertMembership(householdId, input.ownerMembershipId);
    if (input.institutionId) {
      const institution = await this.prisma.institution.findFirst({
        where: { id: input.institutionId, householdId },
        select: { id: true },
      });
      if (!institution) throw new NotFoundException('Instituição não encontrada.');
    }

    if (input.name !== undefined && !input.name.trim()) {
      throw new BadRequestException('O nome não pode estar vazio.');
    }

    // Moeda, tipo e saldo inicial não se editam: reescreveriam o histórico.
    const data = {
      name: input.name?.trim(),
      notes: input.notes,
      iban: input.iban,
      institutionId: input.institutionId,
      ownerMembershipId: input.ownerMembershipId,
    };
    const changedFields = Object.entries(data)
      .filter(([, v]) => v !== undefined)
      .map(([k]) => k);

    return this.prisma.$transaction(async (tx) => {
      const account = await tx.financialAccount.update({ where: { id }, data });
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          action: 'account.updated',
          entityType: 'FinancialAccount',
          entityId: id,
          changedFields,
        },
      });
      return account;
    });
  }

  /** Arquiva: deixa de aceitar movimentos; saldo, movimentos e histórico ficam intactos. */
  archive(householdId: string, id: string) {
    return this.changeStatus(householdId, id, 'ACTIVE', 'ARCHIVED', 'account.archived');
  }

  reactivate(householdId: string, id: string) {
    return this.changeStatus(householdId, id, 'ARCHIVED', 'ACTIVE', 'account.reactivated');
  }

  private async changeStatus(
    householdId: string,
    id: string,
    from: 'ACTIVE' | 'ARCHIVED',
    to: 'ACTIVE' | 'ARCHIVED',
    action: string,
  ) {
    const account = await this.findOne(householdId, id);
    if (account.type === 'CREDIT_CARD') {
      throw new BadRequestException('A conta de um cartão arquiva-se através do cartão.');
    }
    if (account.status !== from) {
      throw new BadRequestException(
        to === 'ARCHIVED' ? 'Só uma conta ativa pode ser arquivada.' : 'Só uma conta arquivada pode ser reativada.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // Condição no WHERE: dois pedidos em simultâneo não duplicam a auditoria.
      const { count } = await tx.financialAccount.updateMany({
        where: { id, householdId, status: from },
        data: { status: to },
      });
      if (count !== 1) throw new ConflictException('A conta foi alterada entretanto. Atualize e tente de novo.');
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          action,
          entityType: 'FinancialAccount',
          entityId: id,
          changedFields: ['status'],
        },
      });
      return { id, status: to };
    });
  }
}
