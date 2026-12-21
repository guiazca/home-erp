import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { newId } from "../shared/id";
import { PrismaService } from "../prisma/prisma.service";
import { holdsLineOf } from "./imported-lines";
import {
  around,
  countLine,
  lockAccountRow,
  lockImportQueues,
  lockMovement,
  type FileRule,
} from "./import-ledger-guards";
import { reason } from "./reason";

/** What the link needs from the database. */
export interface LinkPorts {
  prisma: PrismaService;
}

/** The line and the movement it is aimed at, as the person confirmed them. */
export interface LinkInput {
  householdId: string;
  accountId: string;
  accountCurrency: string;
  batchId: string;
  record: {
    id: string;
    parsedAmount: { equals(v: unknown): boolean } | null;
    parsedDate: Date | null;
    parsedCurrency: string | null;
    externalId: string | null;
  };
  transactionId: string;
  actorId?: string;
}

/** Refused by every link that does not fit; the message is the one the person sees. */
const UNLINKABLE =
  "Não é possível ligar a linha a esse movimento: não corresponde a esta conta e valor, foi anulado ou já tem uma linha deste extrato.";

/**
 * Links an imported record to an EXISTING ledger transaction instead of
 * creating a new one. The transaction's values are never changed: only the
 * link and a confirmed reconciliation match are written. Refuses (nothing
 * written) when the target is not an equivalent movement of this household and
 * account still without a line of this account; returns false when the line
 * itself was already imported.
 */
export async function linkRecord(
  ports: LinkPorts,
  input: LinkInput,
  fileRule: FileRule,
  acceptsLine: (tx: Prisma.TransactionClient) => Promise<boolean>,
): Promise<boolean> {
  const {
    householdId,
    accountId,
    accountCurrency,
    batchId,
    record,
    transactionId,
    actorId,
  } = input;
  const posting = await ports.prisma.posting.findFirst({
    where: {
      accountId,
      amount: record.parsedAmount as never,
      transactionId,
      // One line of each account per movement.
      transaction: {
        householdId,
        status: { not: "CANCELLED" },
        NOT: holdsLineOf(accountId),
      },
    },
    select: {
      id: true,
      currency: true,
      transaction: { select: { date: true } },
    },
  });
  if (!posting) {
    // The same line confirmed at the same moment: it is the one holding the movement.
    if (
      (await ports.prisma.importedRecord.count({
        where: { id: record.id, isImported: true },
      })) > 0
    )
      return false;
    throw new BadRequestException({ message: UNLINKABLE, messageCode: 'IMPORT_LINK_UNLINKABLE' });
  }
  // The same value far away in time is not evidence of the same payment.
  const window = around(record.parsedDate!);
  if (
    posting.transaction.date < window.gte ||
    posting.transaction.date > window.lte
  ) {
    throw new BadRequestException(
      { message: "Não é possível ligar a linha a esse movimento: as datas estão a mais de 5 dias uma da outra.", messageCode: 'IMPORT_LINK_DATES_TOO_FAR' },
    );
  }
  // The same number in another currency is not the same money.
  const lineCurrency = (
    record.parsedCurrency ?? accountCurrency
  ).toUpperCase();
  if (
    lineCurrency !== accountCurrency.toUpperCase() ||
    posting.currency.toUpperCase() !== lineCurrency
  ) {
    throw new BadRequestException(
      { message: `Não é possível ligar com moedas diferentes: a linha está em ${lineCurrency}, a conta em ${accountCurrency} e o movimento em ${posting.currency}.`, messageCode: 'IMPORT_LINK_CURRENCY_MISMATCH', messageParams: { lineCurrency, accountCurrency, postingCurrency: posting.currency } },
    );
  }

  // Checked again inside, under the import queue and the row lock cancelling takes: two lines can
  // never claim one movement, nor one line be used twice.
  return ports.prisma.$transaction(async (tx) => {
    // A link creates no posting: steps 1 and 2 only.
    await lockImportQueues(tx, accountId);
    await lockMovement(tx, householdId, transactionId);
    await lockAccountRow(tx, householdId, accountId);
    // The same rule as the creation of a line: a copy of a line already imported is not
    // linked again, whichever movement it is aimed at. Checked before anything is written.
    const repeats = !(await acceptsLine(tx));
    if (repeats) return false;
    const claim = await tx.importedRecord.updateMany({
      where: { id: record.id, isImported: false },
      data: { isImported: true },
    });
    if (claim.count !== 1) return false;
    const movement = await tx.transaction.findFirst({
      where: {
        id: transactionId,
        householdId,
        status: { not: "CANCELLED" },
        postings: {
          some: { accountId, amount: record.parsedAmount as never },
        },
        date: window,
        NOT: holdsLineOf(accountId),
      },
      select: { importedRecordId: true },
    });
    // Thrown, so the claim is undone.
    if (!movement) throw new BadRequestException({ message: UNLINKABLE, messageCode: 'IMPORT_LINK_UNLINKABLE' });
    if (movement.importedRecordId === null) {
      await tx.transaction.update({
        where: { id: transactionId },
        data: { importedRecordId: record.id },
      });
    } else {
      // The other side already holds the movement: this line joins it (D16).
      await tx.importedRecordLink.create({
        data: {
          id: newId(),
          householdId,
          importedRecordId: record.id,
          transactionId,
        },
      });
    }
    await tx.reconciliationMatch.create({
      data: {
        id: newId(),
        transactionId,
        score: 100,
        state: "MATCHED",
        scoreDetail: {
          source: "import-link",
          importedRecordId: record.id,
          reason: reason("IMPORT_REASON_MANUAL_LINK"),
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
