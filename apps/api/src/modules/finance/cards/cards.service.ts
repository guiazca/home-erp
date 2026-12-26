import { snapshotOf } from '../transactions/transaction-snapshot';
import { householdToday } from '../../../shared/household-today';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type CardStatement } from '@prisma/client';
import { carryCredit, statementCreditCarriedForward, statementOutstanding, statementStatus } from './statement-math';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import { assertPerson } from '../../../platform/people/assert-person';
import { add, moneyText, subtract, toDecimal, toMoneyString } from '../../../shared/money';
import { formatIso, resolveStatementCycle, type StatementCycle } from '../../../shared/dates';
import { cursorTake, pageSize, toCursorPage } from '../../../shared/cursor-page';
import { textOrCode } from '../../../shared/error-catalog';
import { hiddenAccountIds, noHiddenPostings, visibleCardsWhere, type Viewer } from '../../../platform/visibility/holder-visibility';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';
import { COUNTED_STATUS, countedSql } from '../ledger/counted-movements';

/** What putting one movement on the statement of its date would change, statement by statement. */
function previewAssignment(card: { closingDay: number; dueDay: number }, statements: CardStatement[], date: Date, effect: Prisma.Decimal) {
  const { closingDate } = resolveStatementCycle(date, card.closingDay, card.dueDay);
  const target = formatIso(closingDate);
  const current = statements.map((s) => ({ closing: formatIso(s.closingDate), total: s.totalAmount, paid: s.paidAmount }));
  const isNew = !current.some((s) => s.closing === target);
  const withTarget = isNew
    ? [...current, { closing: target, total: new Prisma.Decimal(0), paid: new Prisma.Decimal(0) }].sort((a, b) =>
        a.closing.localeCompare(b.closing),
      )
    : current;
  const before = carryCredit(withTarget);
  const changed = withTarget.map((s) => (s.closing === target ? { ...s, total: s.total.plus(effect) } : s));
  const after = carryCredit(changed);
  const view = (total: Prisma.Decimal, c: (typeof before)[number]) => ({
    total: toMoneyString(total.toString()),
    outstanding: toMoneyString(c.outstanding.toString()),
    creditCarriedForward: toMoneyString(c.creditCarriedForward.toString()),
  });
  return {
    statementClosingDate: target,
    createsStatement: isNew,
    changes: withTarget.flatMap((s, i) => {
      const a = view(s.total, before[i]!);
      const b = view(changed[i]!.total, after[i]!);
      const same = a.total === b.total && a.outstanding === b.outstanding && a.creditCarriedForward === b.creditCarriedForward;
      return same ? [] : [{ closingDate: s.closing, before: a, after: b }];
    }),
  };
}

function presentStatement(s: CardStatement, today: Date) {
  return {
    id: s.id,
    periodStart: formatIso(s.periodStart),
    periodEnd: formatIso(s.periodEnd),
    closingDate: formatIso(s.closingDate),
    dueDate: formatIso(s.dueDate),
    totalAmount: toMoneyString(s.totalAmount.toString()),
    paidAmount: toMoneyString(s.paidAmount.toString()),
    creditBroughtForward: toMoneyString(s.creditBroughtForward.toString()),
    creditApplied: toMoneyString(s.creditApplied.toString()),
    creditCarriedForward: toMoneyString(statementCreditCarriedForward(s).toString()),
    outstanding: toMoneyString(statementOutstanding(s).toString()),
    currency: s.currency,
    status: statementStatus(s, today),
  };
}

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

  /** Cartão visível ao utilizador; oculto = 404 (ADR-0050). */
  async assertCardVisible(householdId: string, cardId: string, viewer: Viewer): Promise<void> {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    const card = await this.prisma.card.findFirst({
      where: { id: cardId, householdId, ...visibleCardsWhere(hidden) },
      select: { id: true },
    });
    if (!card) throw new NotFoundException({ messageCode: 'CARD_NOT_FOUND' });
  }

  async list(householdId: string, viewer: Viewer) {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    const cards = await this.prisma.card.findMany({
      where: { householdId, status: { not: 'CLOSED' }, ...visibleCardsWhere(hidden) },
      include: {
        institution: { select: { name: true } },
        account: { select: { id: true, openingBalance: true, holderPersonId: true } },
        paymentAccount: { select: { id: true, name: true } },
      },
      orderBy: { name: 'asc' },
    });

    // One query for every card's movements, not one per card.
    const sums = await this.prisma.posting.groupBy({
      by: ['accountId'],
      where: {
        accountId: { in: cards.map((card) => card.accountId) },
        transaction: { householdId, status: COUNTED_STATUS },
      },
      _sum: { amount: true },
    });
    const sumByAccount = new Map(sums.map((s) => [s.accountId, s._sum.amount]));

    return cards.map((card) => {
      // Saldo do passivo: negativo significa dívida.
      const balance = add(card.account.openingBalance.toString(), (sumByAccount.get(card.accountId) ?? new Prisma.Decimal(0)).toString());
      const owed = balance.isNegative() ? balance.negated() : toDecimal('0');

      const availableLimit = card.creditLimit ? toMoneyString(subtract(card.creditLimit.toString(), owed.toString())) : null;

      return {
        id: card.id,
        accountId: card.accountId,
        name: card.name,
        lastFour: card.lastFour,
        currency: card.currency,
        holderPersonId: card.account?.holderPersonId ?? null,
        issuerCountry: card.issuerCountry,
        institutionName: card.institution?.name ?? null,
        paymentAccount: card.paymentAccount,
        creditLimit: card.creditLimit ? toMoneyString(card.creditLimit.toString()) : null,
        currentDebt: toMoneyString(owed.toString()),
        creditBalance: toMoneyString((balance.isPositive() ? balance : toDecimal('0')).toString()),
        availableLimit,
        closingDay: card.closingDay,
        dueDay: card.dueDay,
        status: card.status,
      };
    });
  }

  async findOne(householdId: string, id: string) {
    const card = await this.prisma.card.findFirst({
      where: { id, householdId },
      include: { account: true, paymentAccount: true, institution: true },
    });
    if (!card) throw new NotFoundException({ messageCode: 'CARD_NOT_FOUND' });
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
    actorId?: string,
  ) {
    // FIN-96: the name is trimmed and a blank one refused, as update() already does.
    const name = input.name.trim();
    if (!name) throw new BadRequestException({ messageCode: 'CARD_NAME_EMPTY' });
    if (input.holderPersonId) await assertPerson(this.prisma, householdId, input.holderPersonId);
    const cardId = newId();
    const accountId = newId();

    // Conta de pagamento e instituição têm de ser do mesmo household (invariante I1).
    if (input.paymentAccountId) {
      const pay = await this.prisma.financialAccount.findFirst({
        where: { id: input.paymentAccountId, householdId, type: { not: 'MEAL_BENEFIT' } },
        select: { status: true, kind: true, currency: true },
      });
      if (!pay) throw new NotFoundException({ messageCode: 'CARD_PAYMENT_ACCOUNT_NOT_FOUND' });
      // The same rules as update(): a bank or cash account, and not archived.
      if (pay.kind !== 'ASSET') throw new BadRequestException({ messageCode: 'CARD_PAYMENT_ACCOUNT_NOT_ASSET' });
      if (pay.status !== 'ACTIVE') throw new BadRequestException({ messageCode: 'CARD_PAYMENT_ACCOUNT_ARCHIVED' });
      // A card statement is paid from an account in its own currency; a foreign one would be refused at payment time (FIN-24).
      if (pay.currency.toUpperCase() !== input.currency.toUpperCase()) {
        throw new BadRequestException({ messageCode: 'CARD_PAYMENT_ACCOUNT_CURRENCY_MISMATCH' });
      }
    }
    if (input.institutionId) {
      const inst = await this.prisma.institution.findFirst({
        where: { id: input.institutionId, householdId },
        select: { id: true },
      });
      if (!inst) throw new NotFoundException({ messageCode: 'CARD_INSTITUTION_NOT_FOUND' });
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.financialAccount.create({
        data: {
          id: accountId,
          householdId,
          name,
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
          name,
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
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'card.created',
          entityType: 'Card',
          entityId: cardId,
          changes: auditChanges(null, card, ['name', 'lastFour', 'creditLimit', 'currency', 'closingDay', 'dueDay', 'paymentAccountId']),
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
    actorId?: string,
  ) {
    const card = await this.findOne(householdId, id);
    const previousHolder = card.account?.holderPersonId ?? null;
    if (input.holderPersonId) await assertPerson(this.prisma, householdId, input.holderPersonId, previousHolder);

    if (input.paymentAccountId && input.paymentAccountId !== card.paymentAccountId) {
      const pay = await this.prisma.financialAccount.findFirst({
        where: { id: input.paymentAccountId, householdId, type: { not: 'MEAL_BENEFIT' } },
        select: { status: true, currency: true, kind: true },
      });
      if (!pay) throw new NotFoundException({ messageCode: 'CARD_PAYMENT_ACCOUNT_NOT_FOUND' });
      if (pay.kind !== 'ASSET') throw new BadRequestException({ messageCode: 'CARD_PAYMENT_ACCOUNT_NOT_ASSET' });
      if (pay.status !== 'ACTIVE') throw new BadRequestException({ messageCode: 'CARD_PAYMENT_ACCOUNT_ARCHIVED' });
      if (pay.currency.toUpperCase() !== card.currency.toUpperCase()) {
        throw new BadRequestException({ messageCode: 'CARD_PAYMENT_ACCOUNT_CURRENCY_MISMATCH' });
      }
    }

    const name = input.name?.trim();
    if (input.name !== undefined && !name) throw new BadRequestException({ messageCode: 'CARD_NAME_EMPTY' });
    const data = {
      name,
      lastFour: input.lastFour,
      paymentAccountId: input.paymentAccountId,
      creditLimit: input.creditLimit === undefined ? undefined : input.creditLimit === null ? null : new Prisma.Decimal(input.creditLimit),
    };
    const changedFields = Object.entries(data)
      .filter(([, v]) => v !== undefined)
      .map(([k]) => k);

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM finance.cards WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR NO KEY UPDATE`;
      const before = await tx.card.findFirst({ where: { id, householdId } });
      const updated = await tx.card.update({ where: { id }, data });
      // A conta de passivo do cartão chama-se como o cartão.
      if (name) await tx.financialAccount.update({ where: { id: card.accountId }, data: { name } });
      const holderChanged = input.holderPersonId !== undefined && input.holderPersonId !== previousHolder;
      if (holderChanged) {
        await tx.financialAccount.update({ where: { id: card.accountId }, data: { holderPersonId: input.holderPersonId } });
      }
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'card.updated',
          entityType: 'Card',
          entityId: id,
          changedFields: holderChanged ? [...changedFields, 'holderPersonId'] : changedFields,
          changes: {
            ...auditChanges(before, data, changedFields),
            ...(holderChanged
              ? auditChanges({ holderPersonId: previousHolder }, { holderPersonId: input.holderPersonId }, ['holderPersonId'])
              : {}),
          },
          reason: holderChanged ? `holderPersonId: ${previousHolder ?? 'shared'} → ${input.holderPersonId ?? 'shared'}` : undefined,
        },
      });

      return updated;
    });
  }

  /** Arquiva o cartão e a sua conta de passivo. Faturas, parcelas e pagamentos ficam intactos. */
  archive(householdId: string, id: string, actorId?: string) {
    return this.changeStatus(householdId, id, 'ACTIVE', 'ARCHIVED', 'card.archived', actorId);
  }

  reactivate(householdId: string, id: string, actorId?: string) {
    return this.changeStatus(householdId, id, 'ARCHIVED', 'ACTIVE', 'card.reactivated', actorId);
  }

  private async changeStatus(
    householdId: string,
    id: string,
    from: 'ACTIVE' | 'ARCHIVED',
    to: 'ACTIVE' | 'ARCHIVED',
    action: string,
    actorId?: string,
  ) {
    const card = await this.findOne(householdId, id);
    if (card.status !== from) {
      throw new BadRequestException(
        to === 'ARCHIVED' ? { messageCode: 'CARD_ARCHIVE_ONLY_ACTIVE' } : { messageCode: 'CARD_REACTIVATE_ONLY_ARCHIVED' },
      );
    }

    // Cartão e conta mudam juntos ou não muda nada.
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.card.updateMany({
        where: { id, householdId, status: from },
        data: { status: to },
      });
      if (count !== 1) throw new ConflictException({ messageCode: 'CARD_CHANGED_CONCURRENTLY' });
      await tx.financialAccount.update({ where: { id: card.accountId }, data: { status: to } });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action,
          entityType: 'Card',
          entityId: id,
          changedFields: ['status'],
          changes: auditChanges({ status: from }, { status: to }, ['status']),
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
  async resolveStatement(householdId: string, cardId: string, purchaseDate: Date, client?: Prisma.TransactionClient): Promise<string> {
    const db = client ?? this.prisma;

    const card = await db.card.findUniqueOrThrow({
      where: { id: cardId, householdId },
      select: { closingDay: true, dueDay: true, currency: true },
    });

    const cycle = resolveStatementCycle(purchaseDate, card.closingDay, card.dueDay);
    return this.resolveStatementForCycle(cardId, cycle, card.currency, db);
  }

  // -------------------------------------------------------------------------
  // Movements posted straight to the card's account (not through `cardId`)
  // -------------------------------------------------------------------------

  /** The card whose liability account this is, or null for any other account. */
  cardOfAccount(client: Prisma.TransactionClient, householdId: string, accountId: string) {
    return client.card.findFirst({
      where: { householdId, accountId },
      select: { id: true, closingDay: true, dueDay: true },
    });
  }

  /**
   * Statement of the last cycle already closed on `date`: where an advance goes
   * when nothing is owed, so that its credit reaches every following statement.
   */
  async resolveLastClosedStatement(householdId: string, cardId: string, date: Date, client: Prisma.TransactionClient): Promise<string> {
    const card = await client.card.findUniqueOrThrow({
      where: { id: cardId, householdId },
      select: { closingDay: true, dueDay: true },
    });
    const { periodStart } = resolveStatementCycle(date, card.closingDay, card.dueDay);
    return this.resolveStatement(householdId, cardId, new Date(periodStart.getTime() - 86_400_000), client);
  }

  /**
   * Statement a movement on a card account enters: the one of its date, created
   * when needed, like a purchase made through the card. Refunds too (decision
   * C2-A): what the cycle cannot use is carried forward as credit.
   * Undefined when the account is not a card.
   */
  async statementForAccount(
    client: Prisma.TransactionClient,
    householdId: string,
    accountId: string,
    date: Date,
  ): Promise<string | undefined> {
    const card = await this.cardOfAccount(client, householdId, accountId);
    return card ? this.resolveStatement(householdId, card.id, date, client) : undefined;
  }

  /**
   * Inserts the statements of these cycles as OPEN. A statement that already
   * exists for the same card and closing date is left as it is.
   */
  private async insertOpenStatements(
    cardId: string,
    cycles: StatementCycle[],
    currency: string,
    client: Prisma.TransactionClient,
  ): Promise<void> {
    const rows = cycles.map(
      (c) => Prisma.sql`(${newId()}::uuid, ${cardId}::uuid, ${c.periodStart}::date, ${c.periodEnd}::date,
        ${c.closingDate}::date, ${c.dueDate}::date, ${currency}, 'OPEN', now())`,
    );
    await client.$executeRaw`
      INSERT INTO finance.card_statements
        (id, "cardId", "periodStart", "periodEnd", "closingDate", "dueDate", currency, status, "updatedAt")
      VALUES ${Prisma.join(rows)}
      ON CONFLICT ("cardId", "closingDate") DO NOTHING`;
  }

  /**
   * Resolves (creating the missing ones) the statements of several cycles in two
   * queries, for a purchase in installments (PRF-003, #156). The card lock must
   * already be held by the caller's transaction. Returns ids in the order of `cycles`.
   */
  async resolveStatementsForCycles(
    cardId: string,
    cycles: StatementCycle[],
    currency: string,
    client: Prisma.TransactionClient,
  ): Promise<string[]> {
    const byClosing = new Map<number, StatementCycle>();
    for (const cycle of cycles) byClosing.set(cycle.closingDate.getTime(), cycle);
    const unique = [...byClosing.values()];

    await this.insertOpenStatements(cardId, unique, currency, client);

    const statements = await client.cardStatement.findMany({
      where: { cardId, closingDate: { in: unique.map((c) => c.closingDate) } },
      select: { id: true, closingDate: true },
    });
    const idByClosing = new Map(statements.map((s) => [s.closingDate.getTime(), s.id]));
    return cycles.map((cycle) => {
      const id = idByClosing.get(cycle.closingDate.getTime());
      if (!id) throw new Error(textOrCode('CARD_STATEMENT_MISSING_FOR_CLOSING', { closingDate: cycle.closingDate.toISOString() }));
      return id;
    });
  }

  /** Encontra — ou cria — a fatura de um ciclo já calculado. Idempotente. */
  async resolveStatementForCycle(
    cardId: string,
    cycle: StatementCycle,
    currency: string,
    client?: Prisma.TransactionClient,
  ): Promise<string> {
    const db = client ?? this.prisma;
    // Taken before the insert: otherwise two writers could each wait for the
    // other's uncommitted statement while holding the card.
    if (client) await this.lockCard(cardId, client);

    // INSERT ... ON CONFLICT DO NOTHING: duas compras simultâneas no primeiro dia
    // de um ciclo não podem falhar com violação de unicidade. A segunda espera
    // pelo commit da primeira e lê a fatura que esta criou.
    await this.insertOpenStatements(cardId, [cycle], currency, db);

    const statement = await db.cardStatement.findUniqueOrThrow({
      where: { cardId_closingDate: { cardId, closingDate: cycle.closingDate } },
      select: { id: true },
    });
    return statement.id;
  }

  /**
   * Serialises everything that changes or reads the statements of one card
   * (purchases, refunds, payments, cancellations) until the transaction ends.
   * The lock covers the card and not one statement because carried credit makes
   * every statement depend on the earlier ones. It is advisory, so it does not
   * collide with the row locks taken by archiving the card.
   */
  async lockCard(cardId: string, client: Prisma.TransactionClient): Promise<void> {
    await client.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`card:${cardId}`}, 0))`;
  }

  /**
   * Recalculates the card's statements after a change to one of them.
   *
   * Totals are materialised for performance and are never the source of truth:
   * they can always be rebuilt from the postings.
   */
  async recalculateStatement(statementId: string, client?: Prisma.TransactionClient): Promise<void> {
    const db = client ?? this.prisma;
    const { cardId } = await db.cardStatement.findUniqueOrThrow({ where: { id: statementId }, select: { cardId: true } });
    await this.recalculateCard(cardId, client);
  }

  async recalculateCard(cardId: string, client?: Prisma.TransactionClient): Promise<void> {
    if (!client) return this.prisma.$transaction((tx) => this.recalculateCard(cardId, tx));
    await this.lockCard(cardId, client);

    const statements = await client.cardStatement.findMany({ where: { cardId }, orderBy: { closingDate: 'asc' } });
    // Lines over the card account: charges are negative (they raise the debt),
    // so the total of a statement is their opposite.
    const sums = await client.$queryRaw<Array<{ id: string; total: Prisma.Decimal; paid: Prisma.Decimal }>>`
      SELECT t."cardStatementId" AS id,
             COALESCE(SUM(-p.amount) FILTER (WHERE t.kind <> 'CARD_PAYMENT'), 0) AS total,
             COALESCE(SUM(p.amount) FILTER (WHERE t.kind = 'CARD_PAYMENT'), 0) AS paid
      FROM finance.transactions t
      JOIN finance.postings p ON p."transactionId" = t.id
      JOIN finance.cards c ON c."accountId" = p."accountId"
      JOIN finance.card_statements s ON s.id = t."cardStatementId" AND s."cardId" = c.id
      WHERE c.id = ${cardId}::uuid AND ${countedSql(Prisma.sql`t.status`)}
      GROUP BY t."cardStatementId"`;
    const byId = new Map(sums.map((row) => [row.id, row]));
    const cycles = statements.map((s) => ({
      total: new Prisma.Decimal(byId.get(s.id)?.total ?? 0),
      paid: new Prisma.Decimal(byId.get(s.id)?.paid ?? 0),
    }));

    for (const [index, credit] of carryCredit(cycles).entries()) {
      const statement = statements[index]!;
      const { total, paid } = cycles[index]!;
      const settled = paid.plus(credit.creditApplied);
      const status =
        credit.outstanding.isZero() && (total.greaterThan(0) || paid.greaterThan(0))
          ? 'PAID'
          : settled.greaterThan(0) && credit.outstanding.greaterThan(0)
            ? 'PARTIALLY_PAID'
            : statement.status === 'OPEN'
              ? 'OPEN'
              : 'CLOSED';
      const unchanged =
        statement.status === status &&
        statement.totalAmount.equals(total) &&
        statement.paidAmount.equals(paid) &&
        statement.creditBroughtForward.equals(credit.creditBroughtForward) &&
        statement.creditApplied.equals(credit.creditApplied);
      if (unchanged) continue;
      await client.cardStatement.update({
        where: { id: statement.id },
        data: {
          totalAmount: total,
          paidAmount: paid,
          creditBroughtForward: credit.creditBroughtForward,
          creditApplied: credit.creditApplied,
          status,
        },
      });
    }
  }

  // -------------------------------------------------------------------------
  // Older movements without a statement (decision C3-B)
  // -------------------------------------------------------------------------

  /**
   * Purchases and refunds on the card account that no statement includes, each
   * with what assigning it alone would change. Read only: nothing is assigned
   * until a person confirms that movement.
   */
  async unassignedMovements(householdId: string, cardId: string, viewer: Viewer, options: { limit?: number; cursor?: string } = {}) {
    await this.assertCardVisible(householdId, cardId, viewer);
    const card = await this.findOne(householdId, cardId);
    const limit = pageSize(options.limit);
    const where: Prisma.TransactionWhereInput = {
      householdId,
      cardStatementId: null,
      status: COUNTED_STATUS,
      kind: { in: ['EXPENSE', 'INCOME'] },
      postings: { some: { accountId: card.accountId } },
    };

    // The cursor only marks a position. It must be a movement of this card in this
    // household: the position of any other row would show where it sorts among these.
    // It is checked against the card, not against "unassigned": the row may have
    // been assigned since the previous page, and the list must go on from it.
    if (options.cursor) {
      const owned = await this.prisma.transaction.findFirst({
        where: { id: options.cursor, householdId, postings: { some: { accountId: card.accountId } } },
        select: { id: true },
      });
      if (!owned) return { items: [], nextCursor: null };
    }

    const [rows, statements] = await Promise.all([
      this.prisma.transaction.findMany({
        // The cursor row stays in the query so that `skip: 1` drops it, not the next row.
        where: options.cursor ? { householdId, OR: [where, { id: options.cursor }] } : where,
        include: { postings: true },
        // `id` makes the order total, so the cursor neither repeats nor skips tied rows.
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        ...cursorTake(limit, options.cursor),
      }),
      this.prisma.cardStatement.findMany({ where: { cardId }, orderBy: { closingDate: 'asc' } }),
    ]);
    const page = toCursorPage(rows, limit);
    return {
      nextCursor: page.nextCursor,
      items: page.items.map((m) => {
        // What the card account line adds to the total of a statement.
        const effect = add(...m.postings.filter((p) => p.accountId === card.accountId).map((p) => p.amount.toString())).negated();
        return {
          id: m.id,
          kind: m.kind as 'EXPENSE' | 'INCOME',
          date: formatIso(m.date),
          description: m.description,
          amount: toMoneyString(effect.abs().toString()),
          currency: card.currency,
          preview: previewAssignment(card, statements, m.date, new Prisma.Decimal(effect.toString())),
        };
      }),
    };
  }

  async assignMovement(householdId: string, cardId: string, transactionId: string, viewer: Viewer, actorId?: string) {
    await this.assertCardVisible(householdId, cardId, viewer);
    const card = await this.findOne(householdId, cardId);
    return this.prisma.$transaction(async (tx) => {
      // Same row lock as cancelling: a movement cannot be assigned while it is cancelled.
      await tx.$queryRaw`SELECT id FROM finance.transactions WHERE id = ${transactionId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const movement = await tx.transaction.findFirst({
        where: { id: transactionId, householdId, postings: { some: { accountId: card.accountId } } },
        include: { postings: true },
      });
      if (!movement) throw new NotFoundException({ messageCode: 'CARD_MOVEMENT_NOT_FOUND' });
      if (movement.status === 'CANCELLED' || (movement.kind !== 'EXPENSE' && movement.kind !== 'INCOME')) {
        throw new BadRequestException({ messageCode: 'CARD_MOVEMENT_NOT_STATEMENT_ELIGIBLE' });
      }
      if (movement.cardStatementId) throw new ConflictException({ messageCode: 'CARD_MOVEMENT_ALREADY_ON_STATEMENT' });

      await this.lockCard(cardId, tx);
      const before = await tx.cardStatement.findMany({ where: { cardId }, orderBy: { closingDate: 'asc' } });
      const effect = add(...movement.postings.filter((p) => p.accountId === card.accountId).map((p) => p.amount.toString())).negated();
      const preview = previewAssignment(card, before, movement.date, new Prisma.Decimal(effect.toString()));
      const statementId = await this.resolveStatement(householdId, cardId, movement.date, tx);

      const revisions = await tx.transactionRevision.count({ where: { transactionId } });
      await tx.transactionRevision.create({
        data: {
          id: newId(),
          transactionId,
          revision: revisions + 1,
          previousState: snapshotOf(movement),
          reason: textOrCode('CARD_MOVEMENT_STATEMENT_AUDIT'),
          actorType: actorTypeOf(actorId),
          actorId,
        },
      });
      await tx.transaction.update({ where: { id: transactionId }, data: { cardStatementId: statementId } });
      await this.recalculateCard(cardId, tx);
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'transaction.statement_assigned',
          entityType: 'Transaction',
          entityId: transactionId,
          changedFields: ['cardStatementId'],
          changes: auditChanges(movement, { cardStatementId: statementId }, ['cardStatementId']),
          reason: preview.changes
            .map((c) =>
              textOrCode('CARD_STATEMENT_ASSIGNMENT_CHANGE', {
                closingDate: `${c.closingDate}`,
                outstandingBefore: moneyText(c.before.outstanding, card.currency),
                outstandingAfter: moneyText(c.after.outstanding, card.currency),
                creditBefore: moneyText(c.before.creditCarriedForward, card.currency),
                creditAfter: moneyText(c.after.creditCarriedForward, card.currency),
              }),
            )
            .join('; '),
        },
      });
      return { id: transactionId, cardStatementId: statementId, changes: preview.changes };
    });
  }

  /** Faturas de um cartão, da mais recente para a mais antiga. */
  async listStatements(householdId: string, cardId: string, viewer: Viewer, now?: Date) {
    await this.assertCardVisible(householdId, cardId, viewer);
    const today = await householdToday(this.prisma, householdId, now);

    // All of them: a long installment plan creates years of future statements, and
    // a limit would hide the one that is due now.
    const statements = await this.prisma.cardStatement.findMany({
      where: { cardId },
      orderBy: { closingDate: 'desc' },
    });

    // A voided installment plan leaves its future cycles with nothing on them: there is nothing to show yet.
    const empty = (s: CardStatement) => s.totalAmount.isZero() && s.paidAmount.isZero() && s.creditBroughtForward.isZero();
    return statements.filter((s) => s.periodStart <= today || !empty(s)).map((s) => presentStatement(s, today));
  }

  /** Detalhe de uma fatura, com as suas transações. */
  async statementDetail(householdId: string, statementId: string, viewer: Viewer, now?: Date) {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    const statement = await this.prisma.cardStatement.findFirst({
      where: { id: statementId, card: { householdId, ...visibleCardsWhere(hidden) } },
      include: {
        card: { select: { id: true, name: true, currency: true, accountId: true } },
        transactions: {
          where: { status: COUNTED_STATUS, AND: [noHiddenPostings(hidden)] },
          include: {
            postings: { include: { category: { select: { name: true } } } },
            merchant: { select: { name: true } },
            installment: { include: { plan: { select: { description: true, installmentCount: true } } } },
          },
          orderBy: { date: 'asc' },
        },
      },
    });
    if (!statement) throw new NotFoundException({ messageCode: 'CARD_STATEMENT_NOT_FOUND' });

    return {
      ...presentStatement(statement, await householdToday(this.prisma, householdId, now)),
      card: { id: statement.card.id, name: statement.card.name, currency: statement.card.currency },
      transactions: statement.transactions.map((t) => {
        const categoryPosting = t.postings.find((p) => p.categoryId);
        // A payment has no category line: its amount is the one booked on the card account.
        const amountPosting = categoryPosting ?? t.postings.find((p) => p.accountId === statement.card.accountId);
        return {
          id: t.id,
          date: formatIso(t.date),
          description: t.description,
          kind: t.kind,
          merchant: t.merchant?.name ?? null,
          category: categoryPosting?.category?.name ?? null,
          amount: toMoneyString((amountPosting?.amount ?? new Prisma.Decimal(0)).toString()),
          /** Original amount in another currency, when the purchase had one (issue #2). */
          originalAmount: t.originalAmount ? toMoneyString(t.originalAmount.toString()) : null,
          originalCurrency: t.originalCurrency ?? null,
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
