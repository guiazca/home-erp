import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { newId } from "../shared/id";
import { CardsService } from "../cards/cards.service";
import { TransactionsService } from "../transactions/transactions.service";
import { PrismaService } from "../prisma/prisma.service";
import { holdsLineOf } from "./imported-lines";
import {
  IMPORTED_LINE,
  RECORDED_MOVEMENT,
  RECORDED_SINCE_PREVIEW,
  around,
  auditDeclaration,
  countLine,
  lockAccountRow,
  lockImportQueues,
  recordedSince,
  type FileRule,
} from "./import-ledger-guards";
import { reason } from "./reason";

/** What the card-payment import needs from the rest of the application. */
export interface CardPaymentPorts {
  prisma: PrismaService;
  cards: CardsService;
  transactions: TransactionsService;
}

/**
 * Card payments of this amount on an account (the bank's or the card's side)
 * around this date, that no line of this account's statements stands for yet:
 * the line can be linked to one of them (D16).
 */
export async function cardPaymentsFrom(
  client: Prisma.TransactionClient,
  householdId: string,
  accountId: string,
  amount: Prisma.Decimal,
  date: Date,
) {
  const rows = await client.posting.findMany({
    where: {
      accountId,
      amount,
      transaction: {
        householdId,
        kind: "CARD_PAYMENT",
        status: { not: "CANCELLED" },
        date: around(date),
        NOT: holdsLineOf(accountId),
      },
    },
    select: { transactionId: true, transaction: { select: { date: true } } },
  });
  return rows.map((p) => ({
    transactionId: p.transactionId,
    date: p.transaction.date,
  }));
}

/**
 * A card line the person identified as the payment of a statement. It creates
 * the payment from the bank account and statement they chose, with the same
 * limit as any payment. Never income, never an expense.
 */
export async function importCardPayment(
  ports: CardPaymentPorts,
  householdId: string,
  batchId: string,
  accountId: string,
  fileRule: FileRule,
  record: {
    id: string;
    parsedAmount: Prisma.Decimal | null;
    parsedDate: Date | null;
    parsedCurrency: string | null;
    externalId: string | null;
    parsedDescription: string | null;
  },
  selection: {
    paymentFromAccountId?: string;
    statementId?: string;
    separateMovement?: boolean;
    notRecordedMovement?: boolean;
    allowExcess?: boolean;
  },
  currency: string,
  previewedAt: Date,
  acceptsLine: (tx: Prisma.TransactionClient) => Promise<boolean>,
  actorId?: string,
): Promise<boolean> {
  if (
    !selection.paymentFromAccountId ||
    (!selection.statementId && !selection.allowExcess)
  ) {
    throw new BadRequestException(
      { message: "Escolha a conta de onde saiu o pagamento e a fatura paga.", messageCode: 'IMPORT_CARD_PAYMENT_SOURCE_REQUIRED' },
    );
  }
  if (
    record.parsedCurrency &&
    record.parsedCurrency.toUpperCase() !== currency.toUpperCase()
  ) {
    throw new BadRequestException({ message: "A moeda da linha não é a do cartão.", messageCode: 'IMPORT_CARD_LINE_CURRENCY_MISMATCH' });
  }
  const card = await ports.prisma.card.findFirst({
    where: { householdId, accountId },
    select: { id: true },
  });
  if (!card)
    throw new BadRequestException(
      { message: "Esta conta de cartão não tem um cartão com faturas.", messageCode: 'IMPORT_CARD_ACCOUNT_WITHOUT_STATEMENTS' },
    );

  // Lower case, as stored: another spelling of the same id would queue elsewhere.
  const fromAccountId = selection.paymentFromAccountId.toLowerCase();
  return ports.prisma.$transaction(async (tx) => {
    // Both statements of this money wait here: the card's and the bank's.
    await lockImportQueues(tx, accountId, fromAccountId);
    const claim = await tx.importedRecord.updateMany({
      where: { id: record.id, isImported: false },
      data: { isImported: true },
    });
    if (claim.count !== 1) return false;
    // Under the card lock and the source account: a payment or an expense
    // recorded meanwhile is seen here.
    await ports.cards.lockCard(card.id, tx);
    await lockAccountRow(tx, householdId, fromAccountId);
    // The same rule as any other line, before any money moves.
    const repeats = !(await acceptsLine(tx));
    if (repeats && !selection.separateMovement) {
      throw new BadRequestException(
        { message: `${IMPORTED_LINE} esta linha do extrato já foi importada. Se é outro pagamento, assinale-o como movimento separado.`, messageCode: 'IMPORT_CARD_PAYMENT_LINE_IMPORTED' },
      );
    }
    const existing = await cardPaymentsFrom(
      tx,
      householdId,
      accountId,
      record.parsedAmount!,
      record.parsedDate!,
    );
    if (existing.length > 0 && !selection.notRecordedMovement) {
      throw new BadRequestException(
        { message: `${RECORDED_MOVEMENT} já está registado um pagamento com este valor em datas próximas. Ligue a linha a esse pagamento; se é outro movimento, assinale-o.`, messageCode: 'IMPORT_CARD_PAYMENT_RECORDED' },
      );
    }
    const since = await recordedSince(
      tx,
      householdId,
      accountId,
      record.parsedAmount!,
      record.parsedDate!,
      previewedAt,
    );
    if (since && !selection.notRecordedMovement)
      throw new BadRequestException({ message: RECORDED_SINCE_PREVIEW, messageCode: 'IMPORT_CARD_PAYMENT_RECORDED_SINCE_PREVIEW' });
    // The same money may already be in the ledger as an expense of the bank
    // account (its statement imported first): paying again would take it twice.
    const asExpense = await tx.posting.count({
      where: {
        accountId: fromAccountId,
        amount: record.parsedAmount!.negated(),
        transaction: {
          householdId,
          kind: "EXPENSE",
          status: { not: "CANCELLED" },
          date: around(record.parsedDate!),
        },
      },
    });
    if (asExpense > 0 && !selection.notRecordedMovement) {
      throw new BadRequestException(
        { message: `${RECORDED_MOVEMENT} já existe uma despesa com este valor, em datas próximas, na conta de origem. Se é este pagamento, anule essa despesa em Transações e confirme de novo; se é outro movimento, assinale-o.`, messageCode: 'IMPORT_CARD_PAYMENT_EXPENSE_RECORDED' },
      );
    }
    const overridden =
      repeats || existing.length > 0 || since || asExpense > 0;
    await auditDeclaration(
      tx,
      householdId,
      batchId,
      record.id,
      overridden,
      selection,
      actorId,
    );
    const payment = await ports.transactions.payCardStatementInTx(
      tx,
      householdId,
      {
        cardId: card.id,
        fromAccountId,
        amount: record.parsedAmount!.toString(),
        date: record.parsedDate!,
        statementId: selection.statementId,
        allowExcess: selection.allowExcess,
      },
      actorId,
      {
        provenance: "NORMALIZED",
        importedRecordId: record.id,
        idempotencyKey: `import:${record.id}`,
        // What the person saw in the preview is what gets recorded (TRC-021).
        ...(record.parsedDescription
          ? { description: record.parsedDescription }
          : {}),
      },
    );
    await tx.reconciliationMatch.create({
      data: {
        id: newId(),
        transactionId: payment.id,
        score: 100,
        state: "MATCHED",
        scoreDetail: {
          source: "import",
          importedRecordId: record.id,
          reason: reason("IMPORT_REASON_CARD_PAYMENT_CONFIRMED"),
        },
        isConfirmed: true,
        confirmedAt: new Date(),
        confirmedBy: actorId,
      },
    });
    await countLine(tx, householdId, batchId, record.id, actorId);
    return true;
  });
}
