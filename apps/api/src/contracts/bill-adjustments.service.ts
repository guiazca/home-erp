import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';
import { toDecimal, toMoneyString, moneyText } from '../shared/money';
import { lockBillStanding } from './bill-settlement';
import { assertCurrencyPrecision } from '../shared/money-input';

/** The decisions a person takes about money returned on a paid bill (C7-C). */
@Injectable()
export class BillAdjustmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async detail(householdId: string, billId: string) {
    return this.prisma.$transaction(async (tx) => {
      const found = await lockBillStanding(tx, householdId, billId);
      if (!found) throw new NotFoundException('Fatura não encontrada.');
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
      if (!found) throw new NotFoundException('Fatura não encontrada.');
      const amount = toDecimal(input.amount);
      if (!amount.greaterThan(0)) throw new BadRequestException('O valor tem de ser maior do que zero.');
      assertCurrencyPrecision(input.amount, found.bill.currency, 'amount', found.standing.pending);
      if (amount.greaterThan(found.standing.pending)) {
        throw new BadRequestException(
          `O valor excede o que está por regularizar (${moneyText(toDecimal(found.standing.pending), found.bill.currency)}).`,
        );
      }
      const id = newId();
      await tx.billAdjustment.create({
        data: { id, householdId, billId, kind: input.kind, amount: amount.toString(), note: input.note?.trim() || null, createdById: actorId },
      });
      await tx.auditEvent.create({
        data: {
          id: newId(), householdId, actorType: 'HUMAN', actorId,
          action: 'bill.adjustment_recorded', entityType: 'Bill', entityId: billId,
          reason: `${input.kind} ${toMoneyString(amount.toString())} ${found.bill.currency}`,
        },
      });
      return { id };
    });
  }

  async revoke(householdId: string, billId: string, adjustmentId: string, reason: string, actorId?: string) {
    const why = reason.trim();
    if (!why) throw new BadRequestException('Indique o motivo.');
    return this.prisma.$transaction(async (tx) => {
      const found = await lockBillStanding(tx, householdId, billId);
      if (!found) throw new NotFoundException('Fatura não encontrada.');
      const adjustment = await tx.billAdjustment.findFirst({ where: { id: adjustmentId, householdId, billId } });
      if (!adjustment) throw new NotFoundException('Decisão não encontrada.');
      if (adjustment.revokedAt) throw new BadRequestException('Esta decisão já foi anulada.');
      await tx.billAdjustment.update({
        where: { id: adjustmentId },
        data: { revokedAt: new Date(), revokedById: actorId, revokeReason: why },
      });
      await tx.auditEvent.create({
        data: {
          id: newId(), householdId, actorType: 'HUMAN', actorId,
          action: 'bill.adjustment_revoked', entityType: 'Bill', entityId: billId,
          reason: `${why} (${adjustment.kind} ${toMoneyString(adjustment.amount.toString())})`,
        },
      });
      return { id: adjustmentId, revoked: true };
    });
  }
}
