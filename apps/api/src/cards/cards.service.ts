import { householdToday } from '../shared/household-today';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';
import { assertPerson } from '../people/assert-person';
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
        account: { select: { id: true, openingBalance: true, holderPersonId: true } },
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
          holderPersonId: card.account?.holderPersonId ?? null,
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
      holderPersonId?: string;
    },
  ) {
    if (input.holderPersonId) await assertPerson(this.prisma, householdId, input.holderPersonId);
    const cardId = newId();
    const accountId = newId();

    // Conta de pagamento e instituição têm de ser do mesmo household (invariante I1).
    if (input.paymentAccountId) {
      const pay = await this.prisma.financialAccount.findFirst({
        where: { id: input.paymentAccountId, householdId, type: { not: 'MEAL_BENEFIT' } },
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
          openingBalanceDate: await householdToday(tx, householdId),
          holderPersonId: input.holderPersonId,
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
   * Edita propriedades que não alteram o passado: nome, limite, últimos quatro
   * dígitos e conta de pagamento.
   *
   * Moeda e dias de fecho/vencimento ficam de fora de propósito: as faturas
   * existentes têm datas próprias e a alocação das compras já feitas não pode
   * mudar. O limite só afeta o "disponível", que é sempre calculado.
   */
  async update(
    householdId: string,
    id: string,
    input: {
      name?: string;
      creditLimit?: string | null;
      lastFour?: string | null;
      /** undefined = unchanged; null = sem conta de pagamento. */
      paymentAccountId?: string | null;
      holderPersonId?: string | null;
    },
  ) {
    const card = await this.findOne(householdId, id);
    const previousHolder = card.account?.holderPersonId ?? null;
    if (input.holderPersonId) await assertPerson(this.prisma, householdId, input.holderPersonId, previousHolder);

    if (input.paymentAccountId && input.paymentAccountId !== card.paymentAccountId) {
      const pay = await this.prisma.financialAccount.findFirst({
        where: { id: input.paymentAccountId, householdId, type: { not: 'MEAL_BENEFIT' } },
        select: { status: true, currency: true, kind: true },
      });
      if (!pay) throw new NotFoundException('Conta de pagamento não encontrada.');
      if (pay.kind !== 'ASSET') throw new BadRequestException('A conta de pagamento tem de ser uma conta de ativo.');
      if (pay.status !== 'ACTIVE') throw new BadRequestException('A conta de pagamento está arquivada.');
    }

    const name = input.name?.trim();
    if (input.name !== undefined && !name) throw new BadRequestException('O nome não pode estar vazio.');
    const data = {
      name,
      lastFour: input.lastFour,
      paymentAccountId: input.paymentAccountId,
      creditLimit:
        input.creditLimit === undefined
          ? undefined
          : input.creditLimit === null
            ? null
            : new Prisma.Decimal(input.creditLimit),
    };
    const changedFields = Object.entries(data)
      .filter(([, v]) => v !== undefined)
      .map(([k]) => k);

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.card.update({ where: { id }, data });
      // A conta de passivo do cartão chama-se como o cartão.
      if (name) await tx.financialAccount.update({ where: { id: card.accountId }, data: { name } });
      const holderChanged = input.holderPersonId !== undefined && input.holderPersonId !== previousHolder;
      if (holderChanged) {
        await tx.financialAccount.update({ where: { id: card.accountId }, data: { holderPersonId: input.holderPersonId } });
      }
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          action: 'card.updated',
          entityType: 'Card',
          entityId: id,
          changedFields: holderChanged ? [...changedFields, 'holderPersonId'] : changedFields,
          reason: holderChanged
            ? `holderPersonId: ${previousHolder ?? 'shared'} → ${input.holderPersonId ?? 'shared'}`
            : undefined,
        },
      });
      return updated;
    });
  }

  /** Arquiva o cartão e a sua conta de passivo. Faturas, parcelas e pagamentos ficam intactos. */
  archive(householdId: string, id: string) {
    return this.changeStatus(householdId, id, 'ACTIVE', 'ARCHIVED', 'card.archived');
  }

  reactivate(householdId: string, id: string) {
    return this.changeStatus(householdId, id, 'ARCHIVED', 'ACTIVE', 'card.reactivated');
  }

  private async changeStatus(
    householdId: string,
    id: string,
    from: 'ACTIVE' | 'ARCHIVED',
    to: 'ACTIVE' | 'ARCHIVED',
    action: string,
  ) {
    const card = await this.findOne(householdId, id);
    if (card.status !== from) {
      throw new BadRequestException(
        to === 'ARCHIVED' ? 'Só um cartão ativo pode ser arquivado.' : 'Só um cartão arquivado pode ser reativado.',
      );
    }

    // Cartão e conta mudam juntos ou não muda nada.
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.card.updateMany({
        where: { id, householdId, status: from },
        data: { status: to },
      });
      if (count !== 1) throw new ConflictException('O cartão foi alterado entretanto. Atualize e tente de novo.');
      await tx.financialAccount.update({ where: { id: card.accountId }, data: { status: to } });
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          action,
          entityType: 'Card',
          entityId: id,
          changedFields: ['status'],
        },
      });
      return { id, status: to };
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

  // -------------------------------------------------------------------------
  // Movements posted straight to the card's account (not through `cardId`)
  // -------------------------------------------------------------------------

  /** The card whose liability account this is, or null for any other account. */
  private cardOfAccount(client: Prisma.TransactionClient, householdId: string, accountId: string) {
    return client.card.findFirst({
      where: { householdId, accountId },
      select: { id: true, closingDay: true, dueDay: true },
    });
  }

  /** Statement a charge on a card account enters: the same rule as a purchase made through the card. */
  async statementForCharge(
    client: Prisma.TransactionClient,
    householdId: string,
    accountId: string,
    date: Date,
  ): Promise<string | undefined> {
    const card = await this.cardOfAccount(client, householdId, accountId);
    return card ? this.resolveStatement(card.id, date, client) : undefined;
  }

  /**
   * Statement a refund to a card enters: the one of its cycle, as long as that
   * statement still owes at least the refunded amount. Returns null when the
   * account is not a card.
   *
   * Anything else — no statement in that cycle, already paid, or a refund larger
   * than what is left — is NOT decided here (open question C2): the movement is
   * recorded, the card debt is right, and no statement changes.
   *
   * The statement stays locked until commit, like in a payment, so refunds and
   * payments cannot both take the same outstanding amount.
   */
  async statementForCredit(
    client: Prisma.TransactionClient,
    householdId: string,
    accountId: string,
    date: Date,
    amount: string,
  ): Promise<{ statementId: string | null } | null> {
    const card = await this.cardOfAccount(client, householdId, accountId);
    if (!card) return null;
    const { closingDate } = resolveStatementCycle(date, card.closingDay, card.dueDay);
    const found = await client.cardStatement.findUnique({
      where: { cardId_closingDate: { cardId: card.id, closingDate } },
      select: { id: true },
    });
    if (!found) return { statementId: null };
    await this.lockStatement(found.id, client);
    const fresh = await client.cardStatement.findUniqueOrThrow({
      where: { id: found.id },
      select: { totalAmount: true, paidAmount: true },
    });
    const owed = new Prisma.Decimal(fresh.totalAmount).minus(fresh.paidAmount);
    return { statementId: owed.greaterThanOrEqualTo(amount) ? found.id : null };
  }

  /** Encontra — ou cria — a fatura de um ciclo já calculado. Idempotente. */
  async resolveStatementForCycle(
    cardId: string,
    cycle: StatementCycle,
    currency: string,
    client?: Prisma.TransactionClient,
  ): Promise<string> {
    const db = client ?? this.prisma;

    // INSERT ... ON CONFLICT DO NOTHING: duas compras simultâneas no primeiro dia
    // de um ciclo não podem falhar com violação de unicidade. A segunda espera
    // pelo commit da primeira e lê a fatura que esta criou.
    const newStatementId = newId();
    await db.$executeRaw`
      INSERT INTO card_statements
        (id, "cardId", "periodStart", "periodEnd", "closingDate", "dueDate", currency, status, "updatedAt")
      VALUES
        (${newStatementId}::uuid, ${cardId}::uuid, ${cycle.periodStart}::date, ${cycle.periodEnd}::date,
         ${cycle.closingDate}::date, ${cycle.dueDate}::date, ${currency}, 'OPEN', now())
      ON CONFLICT ("cardId", "closingDate") DO NOTHING`;

    const statement = await db.cardStatement.findUniqueOrThrow({
      where: { cardId_closingDate: { cardId, closingDate: cycle.closingDate } },
      select: { id: true },
    });
    return statement.id;
  }

  /**
   * Bloqueia a linha da fatura até ao fim da transação. Serializa tudo o que
   * altera ou lê o seu total (compras, pagamentos, cancelamentos), para que o
   * valor materializado nunca fique desatualizado por escritas simultâneas.
   *
   * FOR NO KEY UPDATE (e não FOR UPDATE): o INSERT de uma transação que aponta para
   * a fatura já tem um bloqueio FOR KEY SHARE sobre ela, e FOR UPDATE entraria em
   * deadlock com o de outra transação. NO KEY UPDATE serializa sem esse conflito.
   */
  async lockStatement(statementId: string, client: Prisma.TransactionClient): Promise<void> {
    await client.$queryRaw`SELECT id FROM card_statements WHERE id = ${statementId}::uuid FOR NO KEY UPDATE`;
  }

  /**
   * Recalcula o total de uma fatura a partir das transações alocadas.
   *
   * O total é materializado por desempenho mas nunca é fonte de verdade — é
   * sempre reconstruível a partir das postings.
   */
  async recalculateStatement(statementId: string, client?: Prisma.TransactionClient): Promise<void> {
    const db = client ?? this.prisma;
    if (client) await this.lockStatement(statementId, client);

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
