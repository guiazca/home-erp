import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import { toDecimal, toMoneyString, moneyText } from '../../../shared/money';
import { lockBillStanding } from './bill-settlement';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditStamp } from '../../../platform/audit/audit-event';

/** The decisions a person takes about money returned on a paid bill (C7-C). */
@Injectable()
export class BillAdjustmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async detail(householdId: string, billId: string) {
    return this.prisma.$transaction(async (tx) => {
      const found = await lockBillStanding(tx, householdId, billId);
      if (!found) throw new NotFoundException({ messageCode: 'CONTRACT_BILL_NOT_FOUND' });
      const history = await tx.billAdjustment.findMany({
        where: { householdId, billId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return {
        billId,
        currency: found.bill.currency,
        ...found.standing,
        adjustments: history.map((a) => ({
          id: a.id,
          kind: a.kind,
          amount: toMoneyString(a.amount.toString()),
          note: a.note,
          createdAt: a.createdAt.toISOString(),
          revokedAt: a.revokedAt?.toISOString() ?? null,
          revokeReason: a.revokeReason,
        })),
      };
    });
  }

  /** Says what part of the unexplained money is: never more than what is pending. */
  async create(
    householdId: string,
    billId: string,
    input: { kind: 'REDUCTION' | 'REOPENED'; amount: string; note?: string },
    actorId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const found = await lockBillStanding(tx, householdId, billId);
      if (!found) throw new NotFoundException({ messageCode: 'CONTRACT_BILL_NOT_FOUND' });
      if (found.bill.voidedAt) throw new BadRequestException({ messageCode: 'BILL_VOIDED' });
      const amount = toDecimal(input.amount);
      if (!amount.greaterThan(0)) throw new BadRequestException({ messageCode: 'CONTRACT_AMOUNT_NOT_POSITIVE' });
      assertCurrencyPrecision(input.amount, found.bill.currency, 'amount', found.standing.pending);
      if (amount.greaterThan(found.standing.pending)) {
        throw new BadRequestException({
          messageCode: 'CONTRACT_AMOUNT_EXCEEDS_PENDING',
          messageParams: { pending: moneyText(toDecimal(found.standing.pending), found.bill.currency) },
        });
      }
      const id = newId();
      await tx.billAdjustment.create({
        data: {
          id,
          householdId,
          billId,
          kind: input.kind,
          amount: amount.toString(),
          note: input.note?.trim() || null,
          createdById: actorId,
        },
      });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'bill.adjustment_recorded',
          entityType: 'Bill',
          entityId: billId,
          reason: `${input.kind} ${moneyText(amount.toString(), found.bill.currency)}`,
        },
      });
      return { id };
    });
  }

  async revoke(householdId: string, billId: string, adjustmentId: string, reason: string, actorId?: string) {
    const why = reason.trim();
    if (!why) throw new BadRequestException({ messageCode: 'CONTRACT_REASON_REQUIRED' });
    return this.prisma.$transaction(async (tx) => {
      const found = await lockBillStanding(tx, householdId, billId);
      if (!found) throw new NotFoundException({ messageCode: 'CONTRACT_BILL_NOT_FOUND' });
      const adjustment = await tx.billAdjustment.findFirst({ where: { id: adjustmentId, householdId, billId } });
      if (!adjustment) throw new NotFoundException({ messageCode: 'CONTRACT_DECISION_NOT_FOUND' });
      if (adjustment.revokedAt) throw new BadRequestException({ messageCode: 'CONTRACT_DECISION_ALREADY_REVOKED' });
      await tx.billAdjustment.update({
        where: { id: adjustmentId },
        data: { revokedAt: new Date(), revokedById: actorId, revokeReason: why },
      });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'bill.adjustment_revoked',
          entityType: 'Bill',
          entityId: billId,
          reason: `${why} (${adjustment.kind} ${moneyText(adjustment.amount.toString(), found.bill.currency)})`,
        },
      });
      return { id: adjustmentId, revoked: true };
    });
  }
}
