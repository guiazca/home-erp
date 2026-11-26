import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { LedgerService, type PostingInput } from '../ledger/ledger.service';
import { CardsService } from '../cards/cards.service';
import { newId } from '../shared/id';
import { assertPerson } from '../people/assert-person';
import { closeDebitAlerts } from '../contracts/debit-alerts';
import { releaseLinksForCancellation } from '../refunds/refund-guards';
import { firstMatchingRule, matchesRule, proposePattern } from '../categorization/rule-matcher';
import { formatIso, installmentCycles } from '../shared/dates';
import { add, negate, splitIntoInstallments, toMoneyString } from '../shared/money';

/**
 * Operações financeiras de alto nível.
 *
 * Cada operação traduz-se em linhas de livro. As convenções de sinal:
 *
 *   entrada num contentor = positivo    saída = negativo
 *
 *   Despesa        conta   −100   categoria de despesa   +100
 *   Receita        conta  +2000   categoria de receita   −2000
 *   Transferência  conta A −500   conta B                +500
 *   Compra cartão  cartão   −85   categoria de despesa    +85
 *   Pagamento      cartão  +420   conta                  −420
 *
 * Repare no pagamento de fatura: as duas linhas são contas, NENHUMA é
 * categoria. Por isso não pode aparecer em nenhum relatório de despesa. Não é
 * uma regra que alguém tenha de lembrar — é uma consequência da estrutura.
 */
@Injectable()
export class TransactionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly cards: CardsService,
  ) {}

  // -------------------------------------------------------------------------
  // Despesa e receita
  // -------------------------------------------------------------------------

  async createExpense(
    householdId: string,
    input: {
      accountId?: string;
      cardId?: string;
      categoryId: string;
      amount: string;
      currency: string;
      date: Date;
      description: string;
      merchantName?: string;
      notes?: string;
      tags?: string[];
    },
    actorId?: string,
  ): Promise<{ id: string; cardStatementId?: string }> {
    if (!input.accountId && !input.cardId) {
      throw new BadRequestException('Indique uma conta ou um cartão.');
    }
    if (input.accountId && input.cardId) {
      throw new BadRequestException('Indique apenas uma conta ou um cartão, não ambos.');
    }

    return this.prisma.$transaction(async (tx) => {
      let payingAccountId = input.accountId;
      let cardStatementId: string | undefined;

      await this.assertCategoryType(tx, householdId, input.categoryId, 'EXPENSE');
      if (input.accountId) {
        await this.assertAccountCurrency(tx, householdId, input.accountId, input.currency);
        // A charge posted to a card's own account belongs to a statement too.
        cardStatementId = await this.cards.statementForCharge(tx, householdId, input.accountId, input.date);
      }

      if (input.cardId) {
        const card = await tx.card.findFirst({
          where: { id: input.cardId, householdId },
          select: { accountId: true, currency: true },
        });
        if (!card) throw new NotFoundException('Cartão não encontrado.');
        if (card.currency.toUpperCase() !== input.currency.toUpperCase()) {
          throw new BadRequestException(
            `A moeda da compra (${input.currency.toUpperCase()}) tem de ser a do cartão (${card.currency}).`,
          );
        }
        payingAccountId = card.accountId;
        // A alocação à fatura acontece no domínio.
        cardStatementId = await this.cards.resolveStatement(input.cardId, input.date, tx);
      }

      const merchantId = input.merchantName
        ? await this.upsertMerchant(tx, householdId, input.merchantName)
        : undefined;

      const id = await this.ledger.createTransaction(
        {
          householdId,
          kind: 'EXPENSE',
          description: input.description,
          date: input.date,
          notes: input.notes,
          tags: input.tags,
          merchantId,
          cardStatementId,
          actorId,
          postings: [
            {
              accountId: payingAccountId,
              amount: negate(input.amount).toString(),
              currency: input.currency,
            },
            { categoryId: input.categoryId, amount: input.amount, currency: input.currency },
          ],
        },
        tx,
      );

      if (cardStatementId) {
        await this.cards.recalculateStatement(cardStatementId, tx);
      }

      return { id, cardStatementId };
    });
  }

  async createIncome(
    householdId: string,
    input: {
      accountId: string;
      categoryId: string;
      amount: string;
      currency: string;
      date: Date;
      description: string;
      merchantName?: string;
      notes?: string;
    },
    actorId?: string,
  ): Promise<{ id: string; cardStatementId?: string; cardCredit?: 'APPLIED' | 'NOT_APPLIED' }> {
    return this.prisma.$transaction(async (tx) => {
      await this.assertCategoryType(tx, householdId, input.categoryId, 'INCOME');
      await this.assertAccountCurrency(tx, householdId, input.accountId, input.currency);
      // Money into a card account is a refund to the card (payments are CARD_PAYMENT).
      const card = await this.cards.statementForCredit(tx, householdId, input.accountId, input.date, input.amount);
      const cardStatementId = card?.statementId ?? undefined;
      const merchantId = input.merchantName
        ? await this.upsertMerchant(tx, householdId, input.merchantName)
        : undefined;

      const id = await this.ledger.createTransaction(
        {
          householdId,
          kind: 'INCOME',
          description: input.description,
          date: input.date,
          notes: input.notes,
          merchantId,
          cardStatementId,
          actorId,
          postings: [
            { accountId: input.accountId, amount: input.amount, currency: input.currency },
            {
              categoryId: input.categoryId,
              amount: negate(input.amount).toString(),
              currency: input.currency,
            },
          ],
        },
        tx,
      );
      if (cardStatementId) await this.cards.recalculateStatement(cardStatementId, tx);
      if (!card) return { id };
      return { id, cardStatementId, cardCredit: cardStatementId ? 'APPLIED' as const : 'NOT_APPLIED' as const };
    });
  }

  // -------------------------------------------------------------------------
  // Transferência entre contas próprias
  // -------------------------------------------------------------------------

  /**
   * Uma transferência NÃO é receita nem despesa.
   *
   * Ambas as linhas tocam contas; nenhuma toca categoria. Por isso é invisível
   * em qualquer relatório de gastos, sem exceções no código de relatórios.
   *
   * Em transferências internacionais as moedas diferem: cada moeda fecha contra
   * a sua contrapartida, e a tarifa é uma despesa real e separada.
   */
  async createTransfer(
    householdId: string,
    input: {
      fromAccountId: string;
      toAccountId: string;
      amount: string;
      currency: string;
      /** Preenchido apenas quando as moedas diferem. */
      receivedAmount?: string;
      receivedCurrency?: string;
      exchangeRate?: string;
      feeAmount?: string;
      feeCategoryId?: string;
      date: Date;
      description: string;
      notes?: string;
    },
    actorId?: string,
  ): Promise<{ id: string }> {
    if (input.fromAccountId === input.toAccountId) {
      throw new BadRequestException('A conta de origem e a de destino têm de ser diferentes.');
    }

    // Compared uppercased: "EUR" and "eur" taken as two currencies moved the amount twice.
    const isCrossCurrency =
      Boolean(input.receivedCurrency) &&
      input.receivedCurrency!.toUpperCase() !== input.currency.toUpperCase();

    if (isCrossCurrency && !input.receivedAmount) {
      throw new BadRequestException(
        'Numa transferência entre moedas diferentes é obrigatório indicar o valor recebido.',
      );
    }

    return this.prisma.$transaction((tx) =>
      this.createTransferInTx(tx, householdId, input, actorId, isCrossCurrency),
    );
  }

  /** Corpo da transferência, reutilizável dentro de outra transação (emparelhamento). */
  async createTransferInTx(
    tx: Prisma.TransactionClient,
    householdId: string,
    input: Parameters<TransactionsService['createTransfer']>[1],
    actorId: string | undefined,
    isCrossCurrency: boolean,
  ): Promise<{ id: string }> {
    // Uma tarifa sem categoria era aceite e ignorada em silêncio (o dinheiro
    // da tarifa nunca saía da conta). Recusa-se; e a categoria tem de ser de despesa.
    if (input.feeAmount) {
      if (!input.feeCategoryId) {
        throw new BadRequestException('Indique a categoria da tarifa de transferência.');
      }
      await this.assertCategoryType(tx, householdId, input.feeCategoryId, 'EXPENSE');
    }

    // Cada conta só recebe/envia na sua própria moeda.
    await this.assertAccountCurrency(tx, householdId, input.fromAccountId, input.currency);
    await this.assertAccountCurrency(
      tx,
      householdId,
      input.toAccountId,
      isCrossCurrency ? input.receivedCurrency! : input.currency,
    );
    let exchangeRateId: string | undefined;

    if (isCrossCurrency && input.exchangeRate) {
      // A taxa fica registada com a sua data. Movimentos históricos nunca são
      // recalculados com a cotação de hoje.
      // Upsert: a repeated pair/date/rate reuses the row, a different rate on
      // the same day creates its own (was: unique violation → HTTP 409).
      const fromCurrency = input.currency.toUpperCase();
      const toCurrency = input.receivedCurrency!.toUpperCase();
      const effective = new Prisma.Decimal(input.exchangeRate);
      const rate = await tx.exchangeRate.upsert({
        where: {
          fromCurrency_toCurrency_rateDate_source_rate: {
            fromCurrency,
            toCurrency,
            rateDate: input.date,
            source: 'MANUAL',
            rate: effective,
          },
        },
        create: {
          id: newId(),
          fromCurrency,
          toCurrency,
          rate: effective,
          rateDate: input.date,
          source: 'MANUAL',
        },
        update: {},
      });
      exchangeRateId = rate.id;
    }

    const postings: PostingInput[] = [
      {
        accountId: input.fromAccountId,
        amount: negate(input.amount).toString(),
        currency: input.currency,
      },
      isCrossCurrency
        ? {
            accountId: input.toAccountId,
            amount: input.receivedAmount!,
            currency: input.receivedCurrency!,
            exchangeRateId,
          }
        : { accountId: input.toAccountId, amount: input.amount, currency: input.currency },
    ];

    // Numa transferência entre moedas diferentes cada moeda tem de fechar.
    // A contrapartida é a linha simétrica na mesma moeda.
    if (isCrossCurrency) {
      postings.push(
        { accountId: input.toAccountId, amount: input.amount, currency: input.currency },
        {
          accountId: input.fromAccountId,
          amount: negate(input.receivedAmount!).toString(),
          currency: input.receivedCurrency!,
        },
      );
    }

    // A tarifa é um custo real, com categoria própria.
    if (input.feeAmount && input.feeCategoryId) {
      postings.push(
        {
          accountId: input.fromAccountId,
          amount: negate(input.feeAmount).toString(),
          currency: input.currency,
        },
        { categoryId: input.feeCategoryId, amount: input.feeAmount, currency: input.currency },
      );
    }

    const id = await this.ledger.createTransaction(
      {
        householdId,
        kind: 'TRANSFER',
        description: input.description,
        date: input.date,
        notes: input.notes,
        actorId,
        postings,
      },
      tx,
    );
    return { id };
  }

  // -------------------------------------------------------------------------
  // Pagamento de fatura de cartão
  // -------------------------------------------------------------------------

  /**
   * Liquida a dívida do cartão. NÃO é uma despesa.
   *
   * A despesa já aconteceu na compra. Isto move dinheiro da conta para o
   * passivo, reduzindo-o.
   */
  async payCardStatement(
    householdId: string,
    input: {
      cardId: string;
      fromAccountId: string;
      amount: string;
      date: Date;
      statementId?: string;
      notes?: string;
    },
    actorId?: string,
  ): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const card = await tx.card.findFirst({
        where: { id: input.cardId, householdId },
        select: { accountId: true, currency: true, name: true },
      });
      if (!card) throw new NotFoundException('Cartão não encontrado.');
      // O pagamento sai de uma conta na moeda do cartão.
      await this.assertAccountCurrency(tx, householdId, input.fromAccountId, card.currency);

      // Sem fatura indicada, o pagamento vai para a fatura mais antiga com
      // valor em dívida (nunca para a do ciclo da data de pagamento).
      let statementId = input.statementId;
      let outstanding: Prisma.Decimal;
      if (statementId) {
        // Bloqueia a fatura antes de ler a dívida: dois pagamentos simultâneos
        // não podem ambos caber na mesma dívida e, juntos, exceder-na.
        await this.cards.lockStatement(statementId, tx);
        const statement = await tx.cardStatement.findFirst({
          where: { id: statementId, cardId: input.cardId, card: { householdId } },
          select: { totalAmount: true, paidAmount: true },
        });
        if (!statement) throw new NotFoundException('Fatura não encontrada.');
        outstanding = new Prisma.Decimal(statement.totalAmount).minus(statement.paidAmount);
      } else {
        const open = await tx.cardStatement.findMany({
          where: { cardId: input.cardId, card: { householdId }, status: { not: 'PAID' } },
          orderBy: { closingDate: 'asc' },
          select: { id: true, totalAmount: true, paidAmount: true },
        });
        const target = open.find((s) => new Prisma.Decimal(s.totalAmount).greaterThan(s.paidAmount));
        if (!target) throw new BadRequestException('Este cartão não tem valor em dívida.');
        statementId = target.id;
        await this.cards.lockStatement(statementId, tx);
        const fresh = await tx.cardStatement.findUniqueOrThrow({
          where: { id: statementId },
          select: { totalAmount: true, paidAmount: true },
        });
        outstanding = new Prisma.Decimal(fresh.totalAmount).minus(fresh.paidAmount);
      }
      if (new Prisma.Decimal(input.amount).greaterThan(outstanding)) {
        throw new BadRequestException(
          `O pagamento (${input.amount}) excede o valor em dívida da fatura (${outstanding.toFixed(2)}).` +
            (input.statementId ? '' : ' Indique a fatura ou pague em partes.'),
        );
      }

      const id = await this.ledger.createTransaction(
        {
          householdId,
          kind: 'CARD_PAYMENT',
          description: `Pagamento de fatura — ${card.name}`,
          date: input.date,
          notes: input.notes,
          cardStatementId: statementId,
          actorId,
          postings: [
            // Reduz a dívida do cartão.
            { accountId: card.accountId, amount: input.amount, currency: card.currency },
            // Sai da conta de pagamento.
            {
              accountId: input.fromAccountId,
              amount: negate(input.amount).toString(),
              currency: card.currency,
            },
          ],
        },
        tx,
      );

      await this.cards.recalculateStatement(statementId, tx);
      return { id };
    });
  }

  // -------------------------------------------------------------------------
  // Compra parcelada
  // -------------------------------------------------------------------------

  /**
   * Regista a compra UMA vez e deriva a série de parcelas.
   *
   * Cada parcela é alocada à fatura do seu vencimento. As parcelas futuras
   * existem como Expected e entram no fluxo previsto, mas ainda não são gasto
   * realizado.
   */
  async createInstallmentPurchase(
    householdId: string,
    input: {
      cardId: string;
      categoryId: string;
      totalAmount: string;
      installmentCount: number;
      currency: string;
      purchaseDate: Date;
      /** Mês ('YYYY-MM') em que fecha a fatura da 1.ª parcela; por omissão, o ciclo da compra. */
      firstStatementMonth?: string;
      description: string;
      merchantName?: string;
      financedAmount?: string;
    },
    actorId?: string,
  ): Promise<{ planId: string; installments: number }> {
    if (input.installmentCount < 1 || input.installmentCount > 120) {
      throw new BadRequestException('O número de parcelas tem de estar entre 1 e 120.');
    }

    return this.prisma.$transaction(async (tx) => {
      const card = await tx.card.findFirst({
        where: { id: input.cardId, householdId },
        select: { accountId: true, closingDay: true, dueDay: true, currency: true },
      });
      if (!card) throw new NotFoundException('Cartão não encontrado.');
      if (card.currency.toUpperCase() !== input.currency.toUpperCase()) {
        throw new BadRequestException(
          `A moeda da compra (${input.currency.toUpperCase()}) tem de ser a do cartão (${card.currency}).`,
        );
      }
      await this.assertCategoryType(tx, householdId, input.categoryId, 'EXPENSE');

      const financed = input.financedAmount ?? input.totalAmount;

      // A divisão coloca os cêntimos residuais na última parcela.
      const amounts = splitIntoInstallments(financed, input.installmentCount, input.currency);

      // A 1.ª parcela entra na fatura do ciclo da compra (ou na indicada
      // explicitamente); as seguintes, uma fatura por mês.
      const cycles = installmentCycles(
        input.purchaseDate,
        input.installmentCount,
        card.closingDay,
        card.dueDay,
        input.firstStatementMonth,
      );
      const firstDue = cycles[0]!.dueDate;

      const planId = newId();
      const merchantId = input.merchantName
        ? await this.upsertMerchant(tx, householdId, input.merchantName)
        : undefined;

      await tx.installmentPlan.create({
        data: {
          id: planId,
          householdId,
          cardId: input.cardId,
          description: input.description,
          merchantName: input.merchantName,
          principalAmount: new Prisma.Decimal(input.totalAmount),
          financedAmount: new Prisma.Decimal(financed),
          currency: input.currency.toUpperCase(),
          installmentCount: input.installmentCount,
          firstDueDate: firstDue,
          purchaseDate: input.purchaseDate,
        },
      });

      for (const [index, amount] of amounts.entries()) {
        const cycle = cycles[index]!;
        const dueDate = cycle.dueDate;
        const installmentId = newId();
        const statementId = await this.cards.resolveStatementForCycle(
          input.cardId,
          cycle,
          card.currency,
          tx,
        );

        await tx.installment.create({
          data: {
            id: installmentId,
            planId,
            sequence: index + 1,
            amount: new Prisma.Decimal(amount.toString()),
            currency: input.currency.toUpperCase(),
            dueDate,
            status: 'BILLED',
            cardStatementId: statementId,
          },
        });

        // Cada parcela é um evento no livro, ligado à sua origem única.
        await this.ledger.createTransaction(
          {
            householdId,
            kind: 'EXPENSE',
            description: `${input.description} (${index + 1}/${input.installmentCount})`,
            date: dueDate,
            merchantId,
            cardStatementId: statementId,
            installmentId,
            actorId,
            postings: [
              {
                accountId: card.accountId,
                amount: negate(amount.toString()).toString(),
                currency: input.currency,
              },
              {
                categoryId: input.categoryId,
                amount: amount.toString(),
                currency: input.currency,
              },
            ],
          },
          tx,
        );

        await this.cards.recalculateStatement(statementId, tx);
      }

      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          actorId,
          action: 'installment_plan.created',
          entityType: 'InstallmentPlan',
          entityId: planId,
        },
      });

      return { planId, installments: input.installmentCount };
    });
  }

  // -------------------------------------------------------------------------
  // Consultas
  // -------------------------------------------------------------------------

  async list(
    householdId: string,
    filters: {
      from?: Date;
      to?: Date;
      accountId?: string;
      categoryId?: string;
      holderPersonId?: string;
      responsiblePersonId?: string;
      kind?: string;
      search?: string;
      limit?: number;
      cursor?: string;
    },
  ) {
    const limit = Math.min(filters.limit ?? 50, 200);

    const where: Prisma.TransactionWhereInput = {
      householdId,
      status: { not: 'CANCELLED' },
      ...(filters.responsiblePersonId ? { responsiblePersonId: filters.responsiblePersonId } : {}),
      ...(filters.from || filters.to
        ? { date: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } }
        : {}),
      ...(filters.kind ? { kind: filters.kind as Prisma.EnumTransactionKindFilter } : {}),
      ...(filters.search
        ? { description: { contains: filters.search, mode: 'insensitive' } }
        : {}),
      ...(filters.accountId || filters.categoryId || filters.holderPersonId
        ? {
            postings: {
              some: {
                ...(filters.accountId ? { accountId: filters.accountId } : {}),
                // Person filter is a view filter only: the account owner (never access control).
                ...(filters.holderPersonId
                  ? { account: { holderPersonId: filters.holderPersonId } }
                  : {}),
                ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
              },
            },
          }
        : {}),
    };

    const rows = await this.prisma.transaction.findMany({
      where,
      include: {
        postings: {
          include: {
            account: { select: { id: true, name: true, kind: true } },
            category: { select: { id: true, name: true, type: true } },
          },
        },
        merchant: { select: { name: true } },
        installment: {
          include: { plan: { select: { installmentCount: true, description: true } } },
        },
        refundsReceived: { where: { unlinkedAt: null }, select: { amount: true } },
        refundsGiven: { where: { unlinkedAt: null }, select: { amount: true } },
        _count: { select: { refundsReceived: true, refundsGiven: true } },
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: limit + 1,
      ...(filters.cursor ? { cursor: { id: filters.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;

    return {
      items: page.map((t) => this.presentTransaction(t)),
      nextCursor: hasMore ? page[page.length - 1]!.id : null,
    };
  }

  private presentTransaction(t: {
    id: string;
    kind: string;
    status: string;
    description: string;
    date: Date;
    merchant: { name: string } | null;
    installment: { sequence: number; plan: { installmentCount: number; description: string } } | null;
    reversalOfId?: string | null;
    responsiblePersonId?: string | null;
    refundsReceived: { amount: Prisma.Decimal }[];
    refundsGiven: { amount: Prisma.Decimal }[];
    _count: { refundsReceived: number; refundsGiven: number };
    postings: Array<{
      amount: Prisma.Decimal;
      currency: string;
      account: { id: string; name: string; kind: string } | null;
      category: { id: string; name: string; type: string } | null;
    }>;
  }) {
    const categoryPosting = t.postings.find((p) => p.category);
    const accountPostings = t.postings.filter((p) => p.account);

    // O valor apresentado é o da linha de categoria quando existe; numa
    // transferência não existe, e usa-se a linha de saída.
    const signedAmount = categoryPosting
      ? categoryPosting.amount
      : (accountPostings.find((p) => p.amount.isNegative())?.amount ?? new Prisma.Decimal(0));

    return {
      id: t.id,
      kind: t.kind,
      status: t.status,
      description: t.description,
      date: formatIso(t.date),
      merchant: t.merchant?.name ?? null,
      category: categoryPosting?.category
        ? { id: categoryPosting.category.id, name: categoryPosting.category.name, type: categoryPosting.category.type }
        : null,
      // A cross-currency transfer has two postings per account (own currency
      // first, then the counterpart leg): list each account once.
      accounts: accountPostings
        .filter((p, i, all) => all.findIndex((q) => q.account!.id === p.account!.id) === i)
        .map((p) => ({
        id: p.account!.id,
        name: p.account!.name,
        kind: p.account!.kind,
        amount: toMoneyString(p.amount.toString()),
      })),
      amount: toMoneyString(signedAmount.abs().toString()),
      currency: categoryPosting?.currency ?? accountPostings[0]?.currency ?? 'EUR',
      /** Active refund links: money received for this expense, or the part of this credit already identified. */
      refundLinked: toMoneyString(add(...[...t.refundsReceived, ...t.refundsGiven].map((l) => l.amount.toString()))),
      /** True when there are links to look at, including undone ones. */
      refundHistory: t._count.refundsReceived + t._count.refundsGiven > 0,
      /** Set when this movement reverses a previous purchase. */
      reversalOfId: t.reversalOfId ?? null,
      responsiblePersonId: t.responsiblePersonId ?? null,
      installment: t.installment
        ? {
            sequence: t.installment.sequence,
            total: t.installment.plan.installmentCount,
            planDescription: t.installment.plan.description,
          }
        : null,
    };
  }

  /** Cancela uma transação. Não apaga — preserva o histórico. Invariante I8. */
  async cancel(householdId: string, id: string, reason: string, actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      // Bloqueia a transação: dois cancelamentos simultâneos não podem ambos
      // passar a verificação de estado.
      await tx.$queryRaw`SELECT id FROM transactions WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const existing = await tx.transaction.findFirst({
        where: { id, householdId },
        include: { postings: true },
      });
      if (!existing) throw new NotFoundException('Transação não encontrada.');
      return this.cancelInTx(tx, householdId, existing, reason, actorId);
    });
  }

  /** Cancela dentro de uma transação existente. Guarda revisão e auditoria; não apaga nada. */
  async cancelInTx(
    tx: Prisma.TransactionClient,
    householdId: string,
    existing: Prisma.TransactionGetPayload<{ include: { postings: true } }>,
    reason: string,
    actorId?: string,
  ) {
    const id = existing.id;
    if (existing.status === 'CANCELLED') {
      throw new BadRequestException('A transação já está cancelada.');
    }
    const activeReversals = await tx.transaction.count({
      where: { householdId, reversalOfId: id, status: { not: 'CANCELLED' } },
    });
    if (activeReversals > 0) {
      throw new BadRequestException('Esta compra tem estornos ativos. Anule primeiro os estornos.');
    }
    await releaseLinksForCancellation(tx, householdId, id, reason, actorId);
    const revisionCount = await tx.transactionRevision.count({ where: { transactionId: id } });

    await tx.transactionRevision.create({
      data: {
        id: newId(),
        transactionId: id,
        revision: revisionCount + 1,
        previousState: JSON.parse(
          JSON.stringify({
            status: existing.status,
            description: existing.description,
            postings: existing.postings.map((p) => ({
              accountId: p.accountId,
              categoryId: p.categoryId,
              amount: p.amount.toString(),
              currency: p.currency,
            })),
          }),
        ) as Prisma.InputJsonValue,
        reason,
        actorType: 'HUMAN',
        actorId,
      },
    });

    const updated = await tx.transaction.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });

    // Uma parcela cuja transação foi cancelada deixa de ser um compromisso: sem
    // isto continuava «faturada» e aparecia nos compromissos do dashboard.
    if (existing.installmentId) {
      await tx.installment.update({ where: { id: existing.installmentId }, data: { status: 'CANCELLED' } });
    }

    await closeDebitAlerts(tx, householdId, id);

    await tx.auditEvent.create({
      data: {
        id: newId(),
        householdId,
        actorType: 'HUMAN',
        actorId,
        action: 'transaction.cancelled',
        entityType: 'Transaction',
        entityId: id,
        reason,
        changedFields: ['status'],
      },
    });

    if (existing.cardStatementId) {
      await this.cards.recalculateStatement(existing.cardStatementId, tx);
    }

    return updated;
  }

  /** O movimento tem de ser na moeda da conta onde é lançado (nunca uma moeda diferente em silêncio). */
  private async assertAccountCurrency(
    tx: Prisma.TransactionClient,
    householdId: string,
    accountId: string,
    currency: string,
  ): Promise<void> {
    const account = await tx.financialAccount.findFirst({
      where: { id: accountId, householdId },
      select: { currency: true },
    });
    if (!account) throw new NotFoundException('Conta não encontrada.');
    if (account.currency.toUpperCase() !== currency.toUpperCase()) {
      throw new BadRequestException(
        `A moeda do movimento (${currency.toUpperCase()}) tem de ser a da conta (${account.currency}).`,
      );
    }
  }

  /** Despesas só aceitam categorias de despesa; receitas, categorias de receita. */
  private async assertCategoryType(
    tx: Prisma.TransactionClient,
    householdId: string,
    categoryId: string,
    type: 'EXPENSE' | 'INCOME',
  ): Promise<void> {
    const category = await tx.category.findFirst({
      where: { id: categoryId, householdId },
      select: { type: true },
    });
    if (!category) throw new NotFoundException('Categoria não encontrada.');
    if (category.type !== type) {
      throw new BadRequestException(
        type === 'EXPENSE'
          ? 'Uma despesa só pode ter uma categoria de despesa.'
          : 'Uma receita só pode ter uma categoria de receita.',
      );
    }
  }

  private async upsertMerchant(
    tx: Prisma.TransactionClient,
    householdId: string,
    name: string,
  ): Promise<string> {
    const normalized = name.trim().toLowerCase().replace(/\s+/g, ' ');
    const existing = await tx.merchant.findUnique({
      where: { householdId_normalizedName: { householdId, normalizedName: normalized } },
      select: { id: true },
    });
    if (existing) return existing.id;

    const created = await tx.merchant.create({
      data: { id: newId(), householdId, name: name.trim(), normalizedName: normalized },
      select: { id: true },
    });
    return created.id;
  }

  // -------------------------------------------------------------------------
  // Classificação
  // -------------------------------------------------------------------------

  /**
   * Muda a categoria de UMA despesa/receita, por ação explícita do utilizador.
   * Não toca em montantes, datas nem contas, e fica registada em auditoria com a
   * categoria anterior e a nova. Nunca é aplicada em massa nem retroativamente.
   */
  async recategorize(
    householdId: string,
    transactionId: string,
    categoryId: string,
    actorId?: string,
  ): Promise<{ id: string; categoryId: string; changed: boolean }> {
    const transaction = await this.prisma.transaction.findFirst({
      where: { id: transactionId, householdId },
      select: {
        id: true,
        kind: true,
        postings: { select: { id: true, categoryId: true, category: { select: { name: true } } } },
      },
    });
    if (!transaction) throw new NotFoundException('Transação não encontrada.');
    if (transaction.kind !== 'EXPENSE' && transaction.kind !== 'INCOME') {
      throw new BadRequestException('Só despesas e receitas têm categoria.');
    }
    const posting = transaction.postings.find((p) => p.categoryId !== null);
    if (!posting) throw new BadRequestException('A transação não tem lançamento de categoria.');

    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, householdId },
      select: { id: true, name: true, type: true },
    });
    if (!category) throw new NotFoundException('Categoria não encontrada.');
    if (category.type !== transaction.kind) {
      throw new BadRequestException(
        transaction.kind === 'EXPENSE'
          ? 'Uma despesa só pode ter uma categoria de despesa.'
          : 'Uma receita só pode ter uma categoria de receita.',
      );
    }
    if (posting.categoryId === category.id) return { id: transactionId, categoryId, changed: false };

    await this.prisma.$transaction(async (tx) => {
      // Same row lock as a refund: a purchase and its refunds stay in one category.
      await tx.$queryRaw`SELECT id FROM transactions WHERE id = ${transactionId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const linked = await tx.transaction.count({
        where: {
          householdId,
          OR: [
            { id: transactionId, reversalOfId: { not: null } },
            { reversalOfId: transactionId, status: { not: 'CANCELLED' } },
          ],
        },
      });
      if (linked > 0) {
        throw new BadRequestException('Não é possível mudar a categoria de uma compra estornada nem de um estorno.');
      }
      await tx.posting.update({ where: { id: posting.id }, data: { categoryId: category.id } });
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          actorId,
          action: 'transaction.recategorized',
          entityType: 'Transaction',
          entityId: transactionId,
          changedFields: ['categoryId'],
          reason: `Categoria: ${posting.category?.name ?? '—'} → ${category.name}`,
        },
      });
    });
    return { id: transactionId, categoryId, changed: true };
  }

  /** Who answers for this expense. Descriptive only: no amount, date or account changes. */
  async setResponsible(householdId: string, transactionId: string, personId: string | null, actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM transactions WHERE id = ${transactionId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const found = await tx.transaction.findFirst({
        where: { id: transactionId, householdId },
        select: { responsiblePersonId: true },
      });
      if (!found) throw new NotFoundException('Transação não encontrada.');
      if (personId) await assertPerson(tx, householdId, personId, found.responsiblePersonId);
      if (found.responsiblePersonId === personId) return { id: transactionId, changed: false };
      await tx.transaction.update({ where: { id: transactionId }, data: { responsiblePersonId: personId } });
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          actorId,
          action: 'transaction.responsible_changed',
          entityType: 'Transaction',
          entityId: transactionId,
          changedFields: ['responsiblePersonId'],
          reason: `responsiblePersonId: ${found.responsiblePersonId ?? '—'} → ${personId ?? '—'}`,
        },
      });
      return { id: transactionId, changed: true };
    });
  }

  /**
   * Propõe uma regra de categorização a partir de uma transação já categorizada.
   * Só calcula a proposta: criar a regra exige confirmação humana
   * (POST /categorization/rules) e nunca altera transações existentes.
   */
  async proposeRule(householdId: string, transactionId: string) {
    const transaction = await this.prisma.transaction.findFirst({
      where: { id: transactionId, householdId },
      select: {
        id: true,
        kind: true,
        description: true,
        postings: { select: { categoryId: true } },
      },
    });
    if (!transaction) throw new NotFoundException('Transação não encontrada.');
    const categoryId = transaction.postings.find((p) => p.categoryId !== null)?.categoryId ?? null;
    const pattern = proposePattern(transaction.description);
    if (!categoryId || !pattern) return { proposal: null };

    const rules = await this.prisma.categorizationRule.findMany({
      where: { householdId, isActive: true },
      orderBy: { priority: 'asc' },
      select: { id: true, name: true, matchType: true, pattern: true, categoryId: true },
    });
    const covering = firstMatchingRule(rules, transaction.description);
    if (covering && covering.categoryId === categoryId) {
      return { proposal: null, alreadyCoveredBy: { id: covering.id, name: covering.name } };
    }

    const rule = { matchType: 'STARTS_WITH', pattern };
    const recent = await this.prisma.transaction.findMany({
      where: { householdId, kind: transaction.kind, status: { not: 'CANCELLED' }, id: { not: transactionId } },
      orderBy: { date: 'desc' },
      take: 2000,
      select: { description: true },
    });
    const similarCount = recent.filter((t) => matchesRule(rule, t.description)).length;
    return {
      proposal: {
        matchType: 'STARTS_WITH',
        pattern,
        categoryId,
        similarCount,
        conflictsWith: covering ? { id: covering.id, name: covering.name } : null,
      },
    };
  }
}
