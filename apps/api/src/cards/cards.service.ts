import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';
import { add, subtract, toDecimal, toMoneyString } from '../shared/money';
import { formatIso, resolveStatementCycle, type StatementCycle } from '../shared/dates';

/**
 * Cartões de crédito.
 *
 * Um cartão é uma conta de PASSIVO com um ciclo. O saldo negativo é o que se
 * deve.
 *
 * A regra que determina em que fatura entra uma compra vive aqui, no domínio —
 * nunca no frontend. Ver secção 11 do estudo financeiro.
 */
@Injectable()
export class CardsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(householdId: string) {
    const cards = await this.prisma.card.findMany({
      where: { householdId, status: { not: 'CLOSED' } },
      include: {
        institution: { select: { name: true } },
        account: { select: { id: true, openingBalance: true } },
        paymentAccount: { select: { id: true, name: true } },
      },
      orderBy: { name: 'asc' },
    });

    return Promise.all(
      cards.map(async (card) => {
        const sum = await this.prisma.posting.aggregate({
          where: {
            accountId: card.accountId,
            transaction: { status: { not: 'CANCELLED' } },
          },
          _sum: { amount: true },
        });

        // Saldo do passivo: negativo significa dívida.
        const balance = add(
          card.account.openingBalance.toString(),
          (sum._sum.amount ?? new Prisma.Decimal(0)).toString(),
        );
        const owed = balance.isNegative() ? balance.negated() : toDecimal('0');

        const availableLimit = card.creditLimit
          ? toMoneyString(subtract(card.creditLimit.toString(), owed.toString()))
          : null;

        return {
          id: card.id,
          name: card.name,
          lastFour: card.lastFour,
          currency: card.currency,
          issuerCountry: card.issuerCountry,
          institutionName: card.institution?.name ?? null,
          paymentAccount: card.paymentAccount,
          creditLimit: card.creditLimit ? toMoneyString(card.creditLimit.toString()) : null,
          currentDebt: toMoneyString(owed.toString()),
          availableLimit,
          closingDay: card.closingDay,
          dueDay: card.dueDay,
          status: card.status,
        };
      }),
    );
  }

  async findOne(householdId: string, id: string) {
    const card = await this.prisma.card.findFirst({
      where: { id, householdId },
      include: { account: true, paymentAccount: true, institution: true },
    });
    if (!card) throw new NotFoundException('Cartão não encontrado.');
    return card;
  }

  /**
   * Cria o cartão e, com ele, a conta de passivo que o representa.
   * As duas coisas nascem juntas ou nenhuma nasce.
   */
  async create(
    householdId: string,
    input: {
      name: string;
      currency: string;
      closingDay: number;
      dueDay: number;
      creditLimit?: string;
      lastFour?: string;
      issuerCountry?: string;
      institutionId?: string;
      paymentAccountId?: string;
    },
  ) {
    const cardId = newId();
    const accountId = newId();

    // Conta de pagamento e instituição têm de ser do mesmo household (invariante I1).
    if (input.paymentAccountId) {
      const pay = await this.prisma.financialAccount.findFirst({
        where: { id: input.paymentAccountId, householdId },
        select: { id: true },
      });
      if (!pay) throw new NotFoundException('Conta de pagamento não encontrada.');
    }
    if (input.institutionId) {
      const inst = await this.prisma.institution.findFirst({
        where: { id: input.institutionId, householdId },
        select: { id: true },
      });
      if (!inst) throw new NotFoundException('Instituição não encontrada.');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.financialAccount.create({
        data: {
          id: accountId,
          householdId,
          name: input.name,
          kind: 'LIABILITY',
          type: 'CREDIT_CARD',
          currency: input.currency.toUpperCase(),
          country: input.issuerCountry?.toUpperCase(),
          institutionId: input.institutionId,
          openingBalance: new Prisma.Decimal(0),
          openingBalanceDate: new Date(),
        },
      });

      const card = await tx.card.create({
        data: {
          id: cardId,
          householdId,
          accountId,
          institutionId: input.institutionId,
          paymentAccountId: input.paymentAccountId,
          name: input.name,
          lastFour: input.lastFour,
          creditLimit: input.creditLimit ? new Prisma.Decimal(input.creditLimit) : null,
          currency: input.currency.toUpperCase(),
          issuerCountry: input.issuerCountry?.toUpperCase(),
          closingDay: input.closingDay,
          dueDay: input.dueDay,
        },
      });

      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          action: 'card.created',
          entityType: 'Card',
          entityId: cardId,
        },
      });

      return card;
    });
  }

  /**
   * Encontra — ou cria — a fatura em que uma compra numa dada data entra.
   *
   * Idempotente por (cardId, closingDate): chamar duas vezes para o mesmo ciclo
   * devolve a mesma fatura.
   */
  async resolveStatement(
    cardId: string,
    purchaseDate: Date,
    client?: Prisma.TransactionClient,
  ): Promise<string> {
    const db = client ?? this.prisma;

    const card = await db.card.findUniqueOrThrow({
      where: { id: cardId },
      select: { closingDay: true, dueDay: true, currency: true },
    });

    const cycle = resolveStatementCycle(purchaseDate, card.closingDay, card.dueDay);
    return this.resolveStatementForCycle(cardId, cycle, card.currency, db);
  }

  /** Encontra — ou cria — a fatura de um ciclo já calculado. Idempotente. */
  async resolveStatementForCycle(
    cardId: string,
    cycle: StatementCycle,
    currency: string,
    client?: Prisma.TransactionClient,
  ): Promise<string> {
    const db = client ?? this.prisma;

    const existing = await db.cardStatement.findUnique({
      where: { cardId_closingDate: { cardId, closingDate: cycle.closingDate } },
      select: { id: true },
    });
    if (existing) return existing.id;

    const statement = await db.cardStatement.create({
      data: {
        id: newId(),
        cardId,
        periodStart: cycle.periodStart,
        periodEnd: cycle.periodEnd,
        closingDate: cycle.closingDate,
        dueDate: cycle.dueDate,
        currency,
        status: 'OPEN',
      },
      select: { id: true },
    });
    return statement.id;
  }

  /**
   * Recalcula o total de uma fatura a partir das transações alocadas.
   *
   * O total é materializado por desempenho mas nunca é fonte de verdade — é
   * sempre reconstruível a partir das postings.
   */
  async recalculateStatement(statementId: string, client?: Prisma.TransactionClient): Promise<void> {
    const db = client ?? this.prisma;

    const statement = await db.cardStatement.findUniqueOrThrow({
      where: { id: statementId },
      include: { card: { select: { accountId: true } } },
    });

    // Compras: linhas sobre a conta do cartão em transações desta fatura.
    // Negativas (aumentam a dívida) — o total da fatura é o seu simétrico.
    const purchases = await db.posting.aggregate({
      where: {
        accountId: statement.card.accountId,
        transaction: {
          cardStatementId: statementId,
          status: { not: 'CANCELLED' },
          kind: { not: 'CARD_PAYMENT' },
        },
      },
      _sum: { amount: true },
    });

    const payments = await db.posting.aggregate({
      where: {
        accountId: statement.card.accountId,
        transaction: {
          cardStatementId: statementId,
          status: { not: 'CANCELLED' },
          kind: 'CARD_PAYMENT',
        },
      },
      _sum: { amount: true },
    });

    const total = (purchases._sum.amount ?? new Prisma.Decimal(0)).negated();
    const paid = payments._sum.amount ?? new Prisma.Decimal(0);

    const isPaid = paid.greaterThanOrEqualTo(total) && total.greaterThan(0);
    const isPartial = paid.greaterThan(0) && !isPaid;

    await db.cardStatement.update({
      where: { id: statementId },
      data: {
        totalAmount: total,
        paidAmount: paid,
        status: isPaid ? 'PAID' : isPartial ? 'PARTIALLY_PAID' : statement.status === 'OPEN' ? 'OPEN' : 'CLOSED',
      },
    });
  }

  /** Faturas de um cartão, da mais recente para a mais antiga. */
  async listStatements(householdId: string, cardId: string) {
    await this.findOne(householdId, cardId);

    const statements = await this.prisma.cardStatement.findMany({
      where: { cardId },
      orderBy: { closingDate: 'desc' },
      take: 24,
    });

    return statements.map((s) => ({
      id: s.id,
      periodStart: formatIso(s.periodStart),
      periodEnd: formatIso(s.periodEnd),
      closingDate: formatIso(s.closingDate),
      dueDate: formatIso(s.dueDate),
      totalAmount: toMoneyString(s.totalAmount.toString()),
      paidAmount: toMoneyString(s.paidAmount.toString()),
      outstanding: toMoneyString(subtract(s.totalAmount.toString(), s.paidAmount.toString())),
      currency: s.currency,
      status: s.status,
    }));
  }

  /** Detalhe de uma fatura, com as suas transações. */
  async statementDetail(householdId: string, statementId: string) {
    const statement = await this.prisma.cardStatement.findFirst({
      where: { id: statementId, card: { householdId } },
      include: {
        card: { select: { id: true, name: true, currency: true } },
        transactions: {
          where: { status: { not: 'CANCELLED' } },
          include: {
            postings: { include: { category: { select: { name: true } } } },
            merchant: { select: { name: true } },
            installment: { include: { plan: { select: { description: true, installmentCount: true } } } },
          },
          orderBy: { date: 'asc' },
        },
      },
    });
    if (!statement) throw new NotFoundException('Fatura não encontrada.');

    return {
      id: statement.id,
      card: statement.card,
      periodStart: formatIso(statement.periodStart),
      periodEnd: formatIso(statement.periodEnd),
      closingDate: formatIso(statement.closingDate),
      dueDate: formatIso(statement.dueDate),
      totalAmount: toMoneyString(statement.totalAmount.toString()),
      paidAmount: toMoneyString(statement.paidAmount.toString()),
      outstanding: toMoneyString(
        subtract(statement.totalAmount.toString(), statement.paidAmount.toString()),
      ),
      currency: statement.currency,
      status: statement.status,
      transactions: statement.transactions.map((t) => {
        const categoryPosting = t.postings.find((p) => p.categoryId);
        return {
          id: t.id,
          date: formatIso(t.date),
          description: t.description,
          kind: t.kind,
          merchant: t.merchant?.name ?? null,
          category: categoryPosting?.category?.name ?? null,
          amount: toMoneyString((categoryPosting?.amount ?? new Prisma.Decimal(0)).toString()),
          installment: t.installment
            ? {
                sequence: t.installment.sequence,
                total: t.installment.plan.installmentCount,
                planDescription: t.installment.plan.description,
              }
            : null,
        };
      }),
    };
  }
}
