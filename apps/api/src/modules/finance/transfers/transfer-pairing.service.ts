import { householdToday } from '../../../shared/household-today';
import { textOrCode } from '../../../shared/error-catalog';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { outstandingAfterChange } from '../cards/statement-math';
import { formatIso } from '../../../shared/dates';
import { TransactionsService } from '../transactions/transactions.service';
import { CardsService } from '../cards/cards.service';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { pickRate } from '../exchange-rates/rate-policy';
import { negate, toDecimal, toMoneyString } from '../../../shared/money';
import { assertTransactionsVisible, hiddenAccountIds, noHiddenPostings, type Viewer } from '../../../platform/visibility/holder-visibility';
import { newId } from '../../../shared/id';
import { countActiveLinks } from '../refunds/refund-guards';
import { carryImportedLines, importedRecordIdsOf } from '../imports/imported-lines';
import { snapshotOf } from '../transactions/transaction-snapshot';
import type { TransactionStatus } from '@prisma/client';
import {
  CROSS_CURRENCY_TOLERANCE,
  CROSS_CURRENCY_WINDOW_DAYS,
  findTransferCandidates,
  isPairable,
  type PairCandidate,
  type PairItem,
} from './transfer-pairing';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';
import { COUNTED_STATUS } from '../ledger/counted-movements';

const DAY_MS = 86_400_000;
/**
 * Most movements analysed per query. Three queries run (the period, the margin
 * before it and the margin after it), each capped at this. Past the cap the
 * analysis is partial: pairs found in the loaded movements are still returned,
 * marked ambiguous when a cut movement could compete for a leg, with an
 * `analysisNote` saying the analysis is incomplete.
 */
const ANALYSIS_LIMIT = 2000;
/** Movements this close outside the period can still pair with one inside it. */
const EDGE_DAYS = CROSS_CURRENCY_WINDOW_DAYS;

type LoadedItem = PairItem & { isCardAccount: boolean; cardStatementId: string | null; inPeriod: boolean };

const addDays = (d: Date, days: number) => new Date(d.getTime() + days * DAY_MS);

@Injectable()
export class TransferPairingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionsService,
    private readonly rates: ExchangeRatesService,
    private readonly cards: CardsService,
  ) {}

  /**
   * Despesas/receitas ainda não canceladas com um único lançamento de conta, no
   * período e nas margens de EDGE_DAYS dias à volta dele. Estas margens são
   * contexto: sem elas, um par na fronteira ou uma ambiguidade com um movimento
   * vizinho não se veria.
   */
  private async loadItems(
    householdId: string,
    from: Date,
    to: Date,
    viewer: Viewer,
  ): Promise<{ items: LoadedItem[]; truncated: boolean; edgeCut: boolean; periodCutAt: Date | null }> {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    const base: Prisma.TransactionWhereInput = {
      householdId,
      AND: [noHiddenPostings(hidden)],
      kind: { in: ['EXPENSE', 'INCOME'] },
      status: COUNTED_STATUS,
      // Benefit card movements are never half of a bank transfer.
      postings: { none: { account: { type: 'MEAL_BENEFIT' } } },
      // Something identified as a refund (or refunded) is not a transfer.
      refundsGiven: { none: { unlinkedAt: null } },
      refundsReceived: { none: { unlinkedAt: null } },
    };
    const select = {
      id: true,
      date: true,
      description: true,
      cardStatementId: true,
      postings: {
        where: { accountId: { not: null } },
        select: { amount: true, currency: true, account: { select: { id: true, name: true, type: true } } },
      },
    } satisfies Prisma.TransactionSelect;
    const newestFirst: Prisma.TransactionOrderByWithRelationInput[] = [{ date: 'desc' }, { id: 'desc' }];
    // One more than analysed, only to know whether anything was left out. The period is read
    // most recent first (as before); each margin is read starting from the nearest movement to the period.
    const [period, before, after] = await Promise.all([
      this.prisma.transaction.findMany({
        where: { ...base, date: { gte: from, lte: to } },
        orderBy: newestFirst,
        take: ANALYSIS_LIMIT + 1,
        select,
      }),
      this.prisma.transaction.findMany({
        where: { ...base, date: { gte: addDays(from, -EDGE_DAYS), lt: from } },
        orderBy: newestFirst,
        take: ANALYSIS_LIMIT + 1,
        select,
      }),
      this.prisma.transaction.findMany({
        where: { ...base, date: { gt: to, lte: addDays(to, EDGE_DAYS) } },
        orderBy: [{ date: 'asc' }, { id: 'asc' }],
        take: ANALYSIS_LIMIT + 1,
        select,
      }),
    ]);
    const inside = new Set(period.slice(0, ANALYSIS_LIMIT).map((t) => t.id));
    const items = [...period.slice(0, ANALYSIS_LIMIT), ...before.slice(0, ANALYSIS_LIMIT), ...after.slice(0, ANALYSIS_LIMIT)].flatMap(
      (t): LoadedItem[] => {
        const p = t.postings[0];
        if (t.postings.length !== 1 || !p?.account) return [];
        return [
          {
            transactionId: t.id,
            accountId: p.account.id,
            accountName: p.account.name,
            date: t.date,
            amount: toMoneyString(p.amount.toString()),
            currency: p.currency,
            description: t.description,
            isCardAccount: p.account.type === 'CREDIT_CARD',
            cardStatementId: t.cardStatementId,
            inPeriod: inside.has(t.id),
          },
        ];
      },
    );
    const periodCut = period.length > ANALYSIS_LIMIT;
    const edgeCut = before.length > ANALYSIS_LIMIT || after.length > ANALYSIS_LIMIT;
    return {
      items,
      truncated: periodCut || edgeCut,
      edgeCut,
      // Newest first: the movements of the period before this date were not loaded.
      periodCutAt: periodCut ? period[ANALYSIS_LIMIT - 1]!.date : null,
    };
  }

  /**
   * Pares propostos para um período (por omissão, os últimos 60 dias). Só entram
   * pares com as duas pernas no período. A ambiguidade é julgada com os movimentos
   * do período e das margens carregadas: um movimento de margem que pudesse ficar
   * com uma perna torna o par ambíguo. Um par que atravessa a fronteira não é
   * candidato; conta-se em `boundaryPairs`.
   *
   * Se o período ou uma margem excede o limite, a análise é PARCIAL: devolvem-se os
   * pares encontrados nos movimentos analisados, com `truncated: true` e
   * `analysisNote`, e `boundaryPairs` é null (não se sabe quantos há). Os pares
   * listados são pares reais, mas podem faltar outros, e a ambiguidade pode não
   * estar completa. Nunca se devolve uma lista vazia como se não houvesse pares.
   */
  async candidates(householdId: string, viewer: Viewer, from?: Date, to?: Date) {
    const end = to ?? (await householdToday(this.prisma, householdId));
    const start = from ?? new Date(end.getTime() - 60 * DAY_MS);
    if (start.getTime() > end.getTime()) throw new BadRequestException({ messageCode: 'TRANSFER_PERIOD_INVERTED' });
    const [{ items, truncated, edgeCut, periodCutAt }, rates] = await Promise.all([
      this.loadItems(householdId, start, end, viewer),
      this.rates.forPeriod(householdId, addDays(start, -EDGE_DAYS), addDays(end, EDGE_DAYS)),
    ]);
    const rateFor = (a: string, b: string, date: Date) => pickRate(rates, a, b, date)?.rate ?? null;
    const byId = new Map(items.map((i) => [i.transactionId, i]));
    // Money leaving a card is never half of a pair, and a card is only paid in its own currency.
    const keepsCardRule = (c: PairCandidate) => {
      const debit = byId.get(c.debit.transactionId)!;
      const credit = byId.get(c.credit.transactionId)!;
      return !debit.isCardAccount && !(credit.isCardAccount && debit.currency !== credit.currency);
    };
    // Ambiguity counts the whole neighbourhood loaded (period and margins): a margin movement that
    // could take a leg makes the pair ambiguous. Only pairs with both legs in the period are listed.
    const all = findTransferCandidates(items, rateFor).filter(keepsCardRule);
    const legsInside = (c: PairCandidate) =>
      [byId.get(c.debit.transactionId)!, byId.get(c.credit.transactionId)!].filter((i) => i.inPeriod).length;
    const inside = all.filter((c) => legsInside(c) === 2);
    // A partial analysis can hide a movement that would compete for a leg: a cut margin (within
    // EDGE_DAYS of either end of the period) or a cut period (movements before its last analysed
    // date, so a candidate up to EDGE_DAYS after that date). Such a candidate is ambiguous, never safe.
    const mayHideCompetitor = (date: Date) =>
      (edgeCut && (date <= addDays(start, EDGE_DAYS) || date >= addDays(end, -EDGE_DAYS))) ||
      (periodCutAt !== null && date <= addDays(periodCutAt, EDGE_DAYS));
    const marked = inside.map((c) => (mayHideCompetitor(c.debit.date) || mayHideCompetitor(c.credit.date) ? { ...c, ambiguous: true } : c));
    // Pairs with one leg in the period and one outside it. Not counted when the analysis is partial.
    const boundaryPairs = truncated ? null : all.filter((c) => legsInside(c) === 1).length;
    const candidates = await Promise.all(
      marked.map(async (c) => ({
        ...c,
        debit: { ...c.debit, date: c.debit.date.toISOString().slice(0, 10) },
        credit: { ...c.credit, date: c.credit.date.toISOString().slice(0, 10) },
        cardPayment: await this.cardPaymentOptions(householdId, byId.get(c.credit.transactionId)!),
      })),
    );
    return {
      period: { from: formatIso(start), to: formatIso(end) },
      limit: ANALYSIS_LIMIT,
      // True when movements of the period, or of its edges, were not all analysed (IMP-020).
      truncated,
      // Set only when the result is partial: says so to the person and to any client.
      analysisNote: truncated ? textOrCode('TRANSFER_ANALYSIS_PARTIAL_NOTE', { limit: ANALYSIS_LIMIT }) : null,
      boundaryPairs,
      candidates,
      // Câmbio só é proposto com taxa de relatório registada (nunca inventada).
      crossCurrencyNote: textOrCode('TRANSFER_CROSS_CURRENCY_NOTE'),
    };
  }

  /**
   * When the money arrives on a card, the pair is a statement payment (decision
   * C6-A). Lists the statements that would still owe once the credit being
   * replaced is gone; the oldest is only the suggestion.
   */
  private async cardPaymentOptions(householdId: string, credit: LoadedItem) {
    if (!credit.isCardAccount) return null;
    const card = await this.prisma.card.findFirst({
      where: { householdId, accountId: credit.accountId },
      select: { id: true, name: true },
    });
    if (!card) return null;
    const statements = await this.prisma.cardStatement.findMany({ where: { cardId: card.id }, orderBy: { closingDate: 'asc' } });
    const owing = outstandingAfterChange(statements, credit.cardStatementId, new Prisma.Decimal(credit.amount)).filter((s) =>
      s.outstandingAfter.greaterThan(0),
    );
    return {
      cardId: card.id,
      cardName: card.name,
      statements: owing.map((s) => ({
        id: s.id,
        closingDate: formatIso(s.closingDate),
        dueDate: formatIso(s.dueDate),
        outstanding: toMoneyString(s.outstandingAfter.toString()),
      })),
      suggestedStatementId: owing[0]?.id ?? null,
    };
  }

  /**
   * Confirma um par: cria UMA transferência e cancela as duas transações
   * originais (com revisão e auditoria; nada é apagado). Tudo numa só transação
   * de base de dados.
   */
  /** Movimentos de um emparelhamento têm de ser visíveis ao utilizador (ADR-0050). */
  assertPairVisible(householdId: string, ids: string[], viewer: Viewer): Promise<void> {
    return assertTransactionsVisible(this.prisma, householdId, ids, viewer);
  }

  async pair(
    householdId: string,
    debitId: string,
    creditId: string,
    actorId?: string,
    statementId?: string,
    allowExcess?: boolean,
    fee?: { amount: string; categoryId: string },
  ) {
    if (debitId === creditId) throw new BadRequestException({ messageCode: 'TRANSFER_SAME_TRANSACTION' });
    const query = {
      where: { id: { in: [debitId, creditId] }, householdId },
      include: { postings: true, reversals: { where: { status: COUNTED_STATUS }, select: { id: true } } },
    } satisfies Prisma.TransactionFindManyArgs;
    const rows = await this.prisma.transaction.findMany(query);
    const debit = rows.find((r) => r.id === debitId);
    const credit = rows.find((r) => r.id === creditId);
    if (!debit || !credit) throw new NotFoundException({ messageCode: 'TRANSFER_TRANSACTION_NOT_FOUND' });

    const toItem = async (t: (typeof rows)[number]): Promise<PairItem & { isCardAccount: boolean }> => {
      if (t.status === 'CANCELLED' || (t.kind !== 'EXPENSE' && t.kind !== 'INCOME')) {
        throw new BadRequestException({ messageCode: 'TRANSFER_ONLY_ACTIVE_EXPENSE_INCOME' });
      }
      // A refund and a refunded purchase belong together: pairing would cancel one side of the link.
      if (t.reversalOfId || (t.reversals?.length ?? 0) > 0) {
        throw new BadRequestException({ messageCode: 'TRANSFER_REFUND_NOT_PAIRABLE' });
      }
      // A movement that settles a planned charge stays linked to it: releasing the link on pairing
      // would leave the charge open after unpairing (senior review, 01b FIN-32).
      if (t.expectedChargeId) {
        throw new BadRequestException({ messageCode: 'TRANSFER_CHARGE_LINKED_NOT_PAIRABLE' });
      }
      const accountPostings = t.postings.filter((p) => p.accountId !== null);
      if (accountPostings.length !== 1) throw new BadRequestException({ messageCode: 'TRANSFER_UNEXPECTED_POSTINGS' });
      const p = accountPostings[0]!;
      const account = await this.prisma.financialAccount.findFirst({
        where: { id: p.accountId!, householdId },
        select: { id: true, name: true, type: true },
      });
      if (!account) throw new NotFoundException({ messageCode: 'TRANSFER_ACCOUNT_NOT_FOUND' });
      if (account.type === 'MEAL_BENEFIT') {
        throw new BadRequestException({ messageCode: 'TRANSFER_BENEFIT_CARD_NOT_PAIRABLE' });
      }
      return {
        transactionId: t.id,
        accountId: account.id,
        accountName: account.name,
        date: t.date,
        amount: toMoneyString(p.amount.toString()),
        currency: p.currency,
        description: t.description,
        isCardAccount: account.type === 'CREDIT_CARD',
      };
    };
    const d = await toItem(debit);
    const c = await toItem(credit);

    // Em câmbio o humano confirma o par. Se existir taxa de relatório para esse dia,
    // a taxa implícita tem de estar dentro da tolerância usada para propor pares
    // (issue #112, item 3). Sem taxa registada, a confirmação continua permitida.
    // With a fee, the debit is capital plus fee (the fee leaves the same account, in the debit currency).
    // The capital is what pairs with the credit; the fee becomes an expense of its own category.
    const feeValue = fee ? toDecimal(fee.amount) : null;
    // FIN-116: the fee is typed by a person, so D8 applies to it in the currency of the debit.
    if (fee) assertCurrencyPrecision(fee.amount, d.currency, 'feeAmount');
    if (feeValue !== null && (!feeValue.isPositive() || feeValue.gte(toDecimal(d.amount).abs()))) {
      throw new BadRequestException({ messageCode: 'TRANSFER_FEE_OUT_OF_RANGE' });
    }
    const capitalDebit: PairItem & { isCardAccount: boolean } =
      feeValue !== null ? { ...d, amount: toMoneyString(toDecimal(d.amount).plus(feeValue).toString()) } : d;

    const cross = d.currency !== c.currency;
    const pairable = cross
      ? toDecimal(capitalDebit.amount).isNegative() &&
        toDecimal(c.amount).isPositive() &&
        d.accountId !== c.accountId &&
        Math.abs(d.date.getTime() - c.date.getTime()) <= CROSS_CURRENCY_WINDOW_DAYS * DAY_MS
      : isPairable(capitalDebit, c);
    if (!pairable) {
      throw new BadRequestException({ messageCode: 'TRANSFER_NOT_PAIRABLE_RULES' });
    }
    if (cross) {
      const rates = await this.rates.forPeriod(householdId, addDays(d.date, -EDGE_DAYS), addDays(c.date, EDGE_DAYS));
      const reference = pickRate(rates, d.currency, c.currency, d.date)?.rate ?? null;
      if (reference !== null && toDecimal(reference).isPositive()) {
        const implied = toDecimal(c.amount).div(toDecimal(capitalDebit.amount).abs());
        const ref = toDecimal(reference);
        if (implied.minus(ref).abs().div(ref).gt(CROSS_CURRENCY_TOLERANCE)) {
          throw new BadRequestException({ messageCode: 'TRANSFER_CROSS_CURRENCY_RATE_OFF' });
        }
      }
    }

    if (d.isCardAccount) {
      throw new BadRequestException({ messageCode: 'TRANSFER_CARD_OUTFLOW_NOT_PAIRABLE' });
    }
    if (feeValue !== null && c.isCardAccount) {
      throw new BadRequestException({ messageCode: 'TRANSFER_FEE_NOT_ON_CARD_PAYMENT' });
    }
    const card = c.isCardAccount
      ? await this.prisma.card.findFirst({ where: { householdId, accountId: c.accountId }, select: { id: true } })
      : null;
    if (c.isCardAccount) {
      if (!card) throw new BadRequestException({ messageCode: 'TRANSFER_CARD_ACCOUNT_WITHOUT_STATEMENTS' });
      if (cross) throw new BadRequestException({ messageCode: 'TRANSFER_CARD_PAYMENT_CURRENCY' });
      if (!statementId && !allowExcess) throw new BadRequestException({ messageCode: 'TRANSFER_CARD_PAYMENT_STATEMENT_REQUIRED' });
    } else if (statementId || allowExcess) {
      throw new BadRequestException({ messageCode: 'TRANSFER_STATEMENT_ONLY_CARD' });
    }

    const amount = negate(capitalDebit.amount).toString();
    const reason = textOrCode('TRANSFER_PAIR_REASON', { debitId, creditId });
    const transferId = await this.prisma.$transaction(async (tx) => {
      // Lock both originals (in id order, so two pairings cannot deadlock) and
      // re-check them: the checks above ran before the transaction.
      for (const id of [debitId, creditId].sort()) {
        await tx.$queryRaw`SELECT id FROM finance.transactions WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      }
      // Read again: what is cancelled, snapshotted and checked is the state under the lock (FIN-017).
      const locked = await tx.transaction.findMany(query);
      const debit = locked.find((r) => r.id === debitId);
      const credit = locked.find((r) => r.id === creditId);
      if (!debit || !credit || [debit, credit].some((t) => t.status === 'CANCELLED' || t.reversals.length > 0)) {
        throw new ConflictException({ messageCode: 'TRANSFER_CHANGED_CONCURRENTLY' });
      }
      if (debit.expectedChargeId || credit.expectedChargeId) {
        throw new BadRequestException({ messageCode: 'TRANSFER_CHARGE_LINKED_NOT_PAIRABLE' });
      }
      // Pairing cancels both originals, which would silently undo a refund link.
      if ((await countActiveLinks(tx, householdId, [debitId, creditId])) > 0) {
        throw new BadRequestException({ messageCode: 'TRANSFER_REFUND_LINKED' });
      }
      // Imported lines of each original, read before they are handed to the transfer: unpairing gives them back.
      const debitRecords = await importedRecordIdsOf(tx, householdId, debitId);
      const creditRecords = await importedRecordIdsOf(tx, householdId, creditId);
      // The originals go first: a card credit being replaced no longer lowers
      // its statement when the payment checks what is owed.
      await this.transactions.cancelInTx(tx, householdId, debit, reason, actorId);
      await this.transactions.cancelInTx(tx, householdId, credit, reason, actorId);
      const created = card
        ? await this.transactions.payCardStatementInTx(
            tx,
            householdId,
            {
              cardId: card.id,
              fromAccountId: d.accountId,
              amount: toMoneyString(amount),
              date: d.date,
              statementId,
              notes: reason,
              allowExcess,
            },
            actorId,
            // Keeps the bank text instead of the generic «Pagamento de fatura» (TRC-021).
            { description: d.description },
          )
        : await this.transactions.createTransferInTx(
            tx,
            householdId,
            {
              fromAccountId: d.accountId,
              toAccountId: c.accountId,
              amount: toMoneyString(amount),
              currency: d.currency,
              ...(cross
                ? {
                    receivedAmount: c.amount,
                    receivedCurrency: c.currency,
                    // No exchange rate is written here: the implied rate is not a reporting rate (issue #112, item 3).
                  }
                : {}),
              ...(fee && feeValue !== null ? { feeAmount: fee.amount, feeCategoryId: fee.categoryId } : {}),
              date: d.date,
              description: textOrCode('TRANSFER_DESCRIPTION', { description: d.description }),
              notes: reason,
            },
            actorId,
            cross,
          );
      // Both statements keep standing for the movement they became (D16).
      await carryImportedLines(tx, householdId, [debitId, creditId], created.id);
      await tx.transferPair.create({
        data: {
          id: newId(),
          householdId,
          debitTransactionId: debitId,
          creditTransactionId: creditId,
          transferTransactionId: created.id,
          debitImportedRecordIds: debitRecords,
          creditImportedRecordIds: creditRecords,
          createdByUserId: actorId ?? null,
        },
      });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'transfer.paired',
          entityType: 'Transaction',
          entityId: created.id,
          reason,
          changedFields: ['kind'],
          changes: auditChanges({ kind: debit.kind }, { kind: 'TRANSFER' }, ['kind']),
        },
      });
      return created.id;
    });
    return { transferId };
  }

  /**
   * Desfaz um emparelhamento (issue #112, fase 1, e pagamentos de fatura, FIN-019). Só para
   * movimentos sem fatura de serviço, parcela, conta prevista ou reembolso ligado.
   * Numa só transação: cancela a transferência (com revisão e auditoria), repõe os
   * originais no estado que tinham antes do par, e devolve as linhas importadas a cada
   * original. Nunca apaga nada; o par fica marcado como desfeito.
   */
  async unpair(householdId: string, transferId: string, reason: string, actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const pair = await tx.transferPair.findFirst({ where: { householdId, transferTransactionId: transferId } });
      if (!pair) throw new NotFoundException({ messageCode: 'TRANSFER_PAIR_NOT_FOUND' });
      if (pair.reversedAt) throw new ConflictException({ messageCode: 'TRANSFER_ALREADY_UNPAIRED' });

      // Same lock order as pairing: the three movements, by id.
      for (const id of [pair.transferTransactionId, pair.debitTransactionId, pair.creditTransactionId].sort()) {
        await tx.$queryRaw`SELECT id FROM finance.transactions WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      }

      const load = (id: string) => tx.transaction.findFirst({ where: { id, householdId }, include: { postings: true } });
      const transfer = await load(pair.transferTransactionId);
      const debit = await load(pair.debitTransactionId);
      const credit = await load(pair.creditTransactionId);
      if (!transfer || !debit || !credit) throw new NotFoundException({ messageCode: 'TRANSFER_TRANSACTION_NOT_FOUND' });

      // A plain transfer between bank accounts, or a card statement payment (FIN-019).
      const cardPayment = transfer.kind === 'CARD_PAYMENT';
      if ((transfer.kind !== 'TRANSFER' && !cardPayment) || transfer.status === 'CANCELLED') {
        throw new BadRequestException({ messageCode: 'TRANSFER_UNPAIR_NOT_SUPPORTED' });
      }
      for (const t of [debit, credit]) {
        // The credit that became a card payment was on the card account, so it has a statement.
        const statementExpected = cardPayment && t.id === credit.id;
        if (t.installmentId || t.expectedChargeId || t.billId || (t.cardStatementId && !statementExpected) || t.reversalOfId) {
          throw new BadRequestException({ messageCode: 'TRANSFER_UNPAIR_NOT_SUPPORTED' });
        }
      }
      if ((await countActiveLinks(tx, householdId, [transferId, debit.id, credit.id])) > 0) {
        throw new BadRequestException({ messageCode: 'TRANSFER_REFUND_LINKED' });
      }
      // The originals must still be the cancelled pair: anything else changed under us.
      if (debit.status !== 'CANCELLED' || credit.status !== 'CANCELLED') {
        throw new ConflictException({ messageCode: 'TRANSFER_CHANGED_CONCURRENTLY' });
      }

      // Restoring puts money back on the accounts: not on one that no longer takes movements (FIN-018).
      // FOR SHARE, as the ledger does, so an archive cannot finish in between.
      const accountIds = [...debit.postings, ...credit.postings].flatMap((p) => (p.accountId ? [p.accountId] : []));
      const accounts = await tx.$queryRaw<Array<{ name: string; status: string }>>`
        SELECT name, status::text AS status
        FROM finance.financial_accounts
        WHERE id = ANY(${accountIds}::uuid[]) AND "householdId" = ${householdId}::uuid
        FOR SHARE`;
      const inactive = accounts.find((account) => account.status !== 'ACTIVE');
      if (inactive) {
        throw new BadRequestException({
          messageCode: inactive.status === 'ARCHIVED' ? 'LEDGER_ACCOUNT_ARCHIVED' : 'LEDGER_ACCOUNT_CLOSED',
          messageParams: { name: inactive.name },
        });
      }
      const correlationId = newId();

      // The state each original had before it was cancelled: the status of its last revision.
      const restore = async (original: typeof debit, records: string[]) => {
        const last = await tx.transactionRevision.findFirst({ where: { transactionId: original.id }, orderBy: { revision: 'desc' } });
        const previous = (last?.previousState as { status?: string } | null)?.status;
        if (!previous || previous === 'CANCELLED') throw new ConflictException({ messageCode: 'TRANSFER_UNPAIR_STATE_UNKNOWN' });
        const changed = await tx.transaction.updateMany({
          where: { id: original.id, householdId, status: 'CANCELLED' },
          data: { status: previous as TransactionStatus },
        });
        if (changed.count !== 1) throw new ConflictException({ messageCode: 'TRANSFER_CHANGED_CONCURRENTLY' });
        const revisionCount = await tx.transactionRevision.count({ where: { transactionId: original.id } });
        await tx.transactionRevision.create({
          data: {
            id: newId(),
            transactionId: original.id,
            revision: revisionCount + 1,
            previousState: snapshotOf(original),
            reason,
            actorType: actorTypeOf(actorId),
            actorId,
          },
        });
        // Each movement has its own history (ADR-0049): the pair's event alone does not say it came back.
        await tx.auditEvent.create({
          data: {
            ...auditStamp(),
            householdId,
            actorType: actorTypeOf(actorId),
            actorId,
            action: 'transaction.restored',
            entityType: 'Transaction',
            entityId: original.id,
            reason,
            changedFields: ['status'],
            changes: auditChanges({ status: original.status }, { status: previous ?? 'POSTED' }, ['status']),
            correlationId,
          },
        });
        for (const recordId of records) {
          await tx.importedRecordLink.upsert({
            where: { importedRecordId: recordId },
            create: { id: newId(), householdId, importedRecordId: recordId, transactionId: original.id },
            update: { transactionId: original.id },
          });
        }
      };

      await this.transactions.cancelInTx(tx, householdId, transfer, reason, actorId, correlationId);
      await restore(debit, pair.debitImportedRecordIds);
      await restore(credit, pair.creditImportedRecordIds);
      // The restored credit lowers its statement again; the cancel above only saw the payment.
      if (credit.cardStatementId) await this.cards.recalculateStatement(credit.cardStatementId, tx);

      await tx.transferPair.update({
        where: { id: pair.id },
        data: { reversedAt: new Date(), reversedByUserId: actorId ?? null, reversalReason: reason },
      });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'transfer.unpaired',
          entityType: 'Transaction',
          entityId: transferId,
          reason,
          changedFields: ['status'],
          changes: auditChanges(transfer, { status: 'CANCELLED' }, ['status']),
          correlationId,
        },
      });
      return { debitTransactionId: debit.id, creditTransactionId: credit.id };
    });
  }
}
