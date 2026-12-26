import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { textOrCode } from '../../../shared/error-catalog';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import {
  ACTIVE_ADJUSTMENTS,
  activePayments,
  billStanding,
  lockBillStanding,
  type Adjustment,
  type DebitRow,
} from '../contracts/bill-settlement';
import { AUTO_RESOLUTION } from '../contracts/debit-alerts';
import { newId } from '../../../shared/id';
import { cursorTake, pageSize, toCursorPage } from '../../../shared/cursor-page';
import { formatIso } from '../../../shared/dates';
import { add, moneyText, percentText, subtract, toDecimal, toFixedNoNegativeZero, toMoneyString } from '../../../shared/money';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import {
  compareDaily,
  normalizeBill,
  yearTotals,
  type DailyComparison,
  type NormalizedBill,
  type ReadingKind,
  type SeriesBill,
} from './consumption-series';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';

/** Faturas lidas para o histórico de consumo de um fornecedor. Mais do que isto mostra-se como truncado. */
export const CONSUMPTION_BILL_LIMIT = 500;

/** Variance over the previous bill, in percent, above which an alert is raised. Per-category later (FIN-15). */
export const VARIANCE_ALERT_THRESHOLD_PERCENT = '15';

/**
 * Faturas de consumo.
 *
 * Uma fatura de eletricidade de €119,30 não é um número: é quantidade, preço
 * unitário, taxas e descontos. Guardar essa estrutura é o que permite responder
 * à pergunta que interessa — "subiu porque consumimos mais ou porque a tarifa
 * aumentou?" — em vez de apenas assinalar que subiu.
 *
 * Ver secção 13 do estudo financeiro.
 */

export interface VarianceBreakdown {
  totalDelta: string;
  totalDeltaPercent: string;
  /** Quanto da variação vem de consumir mais ou menos, a preço constante. */
  consumptionEffect: string | null;
  /** Quanto vem de o preço unitário ter mudado, a consumo constante. */
  priceEffect: string | null;
  /** Quanto vem de impostos e taxas. */
  taxEffect: string | null;
  /** O que não foi possível atribuir — normalmente linhas novas ou removidas. */
  unexplained: string | null;
  /** Diferença de consumo (atual − anterior), na unidade das faturas. */
  consumptionDelta: string | null;
  /** Variação percentual do consumo face à fatura anterior. */
  consumptionDeltaPercent: string | null;
  /** Explicação em texto, para o utilizador ler. */
  narrative: string;
  /** O que não foi possível concluir e porquê. Nunca inventar. */
  limitations: string[];
}

type HistoryBill = Parameters<typeof settlementSummary>[0] & {
  id: string;
  periodStart: Date;
  periodEnd: Date;
  totalAmount: Prisma.Decimal;
  currency: string;
  consumption: Prisma.Decimal | null;
  consumptionUnit: string | null;
  readingKind: ReadingKind | null;
  voidedAt?: Date | null;
  lines: Array<{ lineType: string; amount: Prisma.Decimal }>;
};

/** A bill as the consumption normalisation reads it, with money as strings. */
function toSeriesBill(
  bill: Pick<
    HistoryBill,
    'id' | 'periodStart' | 'periodEnd' | 'totalAmount' | 'currency' | 'consumption' | 'consumptionUnit' | 'readingKind' | 'lines'
  >,
): SeriesBill {
  return {
    id: bill.id,
    periodStart: bill.periodStart,
    periodEnd: bill.periodEnd,
    totalAmount: bill.totalAmount.toString(),
    currency: bill.currency,
    consumption: bill.consumption ? bill.consumption.toString() : null,
    consumptionUnit: bill.consumptionUnit,
    readingKind: bill.readingKind,
    lines: bill.lines.map((l) => ({ lineType: l.lineType, amount: l.amount.toString() })),
  };
}

/** Uma linha do histórico de faturas, igual na janela de comparação e na lista. */
function presentHistoryRow(bill: HistoryBill) {
  const unitPrice = bill.consumption && bill.consumption.greaterThan(0) ? bill.totalAmount.dividedBy(bill.consumption) : null;

  return {
    id: bill.id,
    voided: bill.voidedAt != null,
    periodStart: formatIso(bill.periodStart),
    periodEnd: formatIso(bill.periodEnd),
    totalAmount: toMoneyString(bill.totalAmount.toString()),
    currency: bill.currency,
    consumption: bill.consumption ? bill.consumption.toString() : null,
    consumptionUnit: bill.consumptionUnit,
    /** Preço médio por unidade — total dividido pelo consumo. */
    averageUnitPrice: unitPrice ? unitPrice.toFixed(6) : null,
    lineCount: bill.lines.length,
    ...consumptionFields(bill),
    ...settlementSummary(bill),
  };
}

/** Campos normalizados por dia e a separação entre consumo, impostos e taxas (#285). */
function consumptionFields(bill: HistoryBill) {
  const n = normalizeBill(toSeriesBill(bill));
  return {
    periodDays: n.periodDays,
    dailyConsumption: n.dailyConsumption,
    dailyAmount: n.dailyAmount,
    readingKind: n.readingKind,
    taxAmount: n.taxAmount,
    consumptionCharge: n.consumptionCharge,
    unitPriceNet: n.unitPriceNet,
  };
}

function settlementSummary(
  bill: Parameters<typeof billStanding>[0] & { payments: Array<{ transaction: DebitRow }>; adjustments: Adjustment[] },
) {
  const standing = billStanding(
    bill,
    bill.payments.map((p) => p.transaction),
    bill.adjustments,
  );
  return {
    pendingSettlement: standing.pending,
    hasSettlement: [standing.pending, standing.reduced, standing.reopened].some((v) => toDecimal(v).greaterThan(0)),
  };
}

/**
 * Tipo da alerta de variância. Só se diz «consumo» ou «tarifa» quando a decomposição
 * o mostra; sem decomposição, ou quando nem consumo nem preço explicam a subida, a causa
 * é desconhecida (#148).
 */
export function alertTypeFor(input: {
  increased: boolean;
  taxEffect: string | null;
  consumptionEffect: string | null;
  priceEffect: string | null;
}): 'AMOUNT_INCREASE' | 'TARIFF_INCREASE' | 'CONSUMPTION_INCREASE' | 'AMOUNT_DECREASE' {
  if (!input.increased) return 'AMOUNT_DECREASE';
  if (input.taxEffect === null || input.consumptionEffect === null || input.priceEffect === null) {
    return 'AMOUNT_INCREASE';
  }
  const consumption = toDecimal(input.consumptionEffect);
  const price = toDecimal(input.priceEffect);
  if (price.greaterThan(0) && price.abs().greaterThan(consumption.abs())) return 'TARIFF_INCREASE';
  if (consumption.greaterThan(0)) return 'CONSUMPTION_INCREASE';
  return 'AMOUNT_INCREASE';
}

@Injectable()
export class BillsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    householdId: string,
    input: {
      providerId: string;
      contractId?: string;
      billNumber?: string;
      periodStart: Date;
      periodEnd: Date;
      issueDate: Date;
      dueDate: Date;
      totalAmount: string;
      currency: string;
      previousReading?: string;
      currentReading?: string;
      consumption?: string;
      consumptionUnit?: string;
      readingKind?: ReadingKind;
      /** The person saw the warning: this really is another bill. */
      allowDuplicate?: boolean;
      lines?: Array<{
        description: string;
        lineType?: string;
        quantity?: string;
        unit?: string;
        unitPrice?: string;
        amount: string;
      }>;
    },
    actorId?: string,
  ) {
    const provider = await this.prisma.provider.findFirst({
      where: { id: input.providerId, householdId },
    });
    if (!provider) throw new NotFoundException({ messageCode: 'BILL_PROVIDER_NOT_FOUND' });
    if (provider.isActive === false) {
      throw new BadRequestException({ messageCode: 'BILL_PROVIDER_ARCHIVED' });
    }

    assertCurrencyPrecision(input.totalAmount, input.currency, 'totalAmount');
    for (const line of input.lines ?? []) assertCurrencyPrecision(line.amount, input.currency, 'lines.amount');

    if (input.periodEnd < input.periodStart) {
      throw new BadRequestException({ messageCode: 'BILL_PERIOD_INVERTED' });
    }

    // The contract must belong to this household (invariant I1), to this provider
    // and be billed in the contracted currency.
    if (input.contractId) {
      const contract = await this.prisma.contract.findFirst({
        where: { id: input.contractId, householdId },
        select: { providerId: true, currency: true },
      });
      if (!contract) throw new NotFoundException({ messageCode: 'BILL_CONTRACT_NOT_FOUND' });
      if (contract.providerId !== input.providerId) {
        throw new BadRequestException({ messageCode: 'BILL_CONTRACT_OTHER_PROVIDER' });
      }
      if (contract.currency !== input.currency.toUpperCase()) {
        throw new BadRequestException({ messageCode: 'BILL_CURRENCY_MISMATCH', messageParams: { currency: contract.currency } });
      }
    }

    const billId = newId();

    // O consumo deriva das leituras quando ambas existem.
    const consumption =
      input.consumption ??
      (input.previousReading && input.currentReading ? subtract(input.currentReading, input.previousReading).toString() : undefined);

    return this.prisma.$transaction(async (tx) => {
      // FOR SHARE: the contract cannot change currency or provider until this
      // bill exists, and a change already running is waited for and re-read.
      if (input.contractId) {
        const [locked] = await tx.$queryRaw<Array<{ providerId: string; currency: string }>>`
          SELECT "providerId", currency::text AS currency FROM finance.contracts
          WHERE id = ${input.contractId}::uuid AND "householdId" = ${householdId}::uuid FOR SHARE`;
        if (!locked || locked.providerId !== input.providerId || locked.currency !== input.currency.toUpperCase()) {
          throw new BadRequestException({ messageCode: 'BILL_CONTRACT_CHANGED_CONCURRENTLY' });
        }
      }

      // The same bill typed twice is owed twice (financial audit, FIN-004). The provider row
      // makes two identical requests queue, so the second sees the first.
      await tx.$queryRaw`SELECT id FROM finance.providers WHERE id = ${input.providerId}::uuid AND "householdId" = ${householdId}::uuid FOR NO KEY UPDATE`;
      if (!input.allowDuplicate) {
        const same = await tx.bill.count({
          where: {
            householdId,
            providerId: input.providerId,
            voidedAt: null,
            OR: [
              ...(input.billNumber ? [{ billNumber: input.billNumber }] : []),
              { periodStart: input.periodStart, periodEnd: input.periodEnd, totalAmount: new Prisma.Decimal(input.totalAmount) },
            ],
          },
        });
        if (same > 0) throw new ConflictException({ messageCode: 'BILL_POSSIBLE_DUPLICATE' });
      }

      const bill = await tx.bill.create({
        data: {
          id: billId,
          householdId,
          providerId: input.providerId,
          contractId: input.contractId,
          billNumber: input.billNumber,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          issueDate: input.issueDate,
          dueDate: input.dueDate,
          totalAmount: new Prisma.Decimal(input.totalAmount),
          currency: input.currency.toUpperCase(),
          previousReading: input.previousReading ? new Prisma.Decimal(input.previousReading) : null,
          currentReading: input.currentReading ? new Prisma.Decimal(input.currentReading) : null,
          consumption: consumption ? new Prisma.Decimal(consumption) : null,
          consumptionUnit: input.consumptionUnit,
          // Sem indicação, a leitura é desconhecida: nunca se assume que é real.
          readingKind: input.readingKind ?? null,
          lines: input.lines
            ? {
                create: input.lines.map((line, index) => ({
                  id: newId(),
                  description: line.description,
                  lineType: line.lineType ?? 'OTHER',
                  quantity: line.quantity ? new Prisma.Decimal(line.quantity) : null,
                  unit: line.unit,
                  unitPrice: line.unitPrice ? new Prisma.Decimal(line.unitPrice) : null,
                  amount: new Prisma.Decimal(line.amount),
                  currency: input.currency.toUpperCase(),
                  sortOrder: index,
                })),
              }
            : undefined,
        },
      });

      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'bill.created',
          entityType: 'Bill',
          entityId: billId,
          changes: auditChanges(null, bill, ['billNumber', 'totalAmount', 'currency', 'issueDate', 'dueDate', 'periodStart', 'periodEnd']),
        },
      });

      return bill;
    });
  }

  /** One bill as it was typed, to correct it. */
  async findOne(householdId: string, billId: string) {
    const bill = await this.prisma.bill.findFirst({
      where: { id: billId, householdId },
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!bill) throw new NotFoundException({ messageCode: 'BILL_NOT_FOUND' });
    return {
      id: bill.id,
      providerId: bill.providerId,
      contractId: bill.contractId,
      billNumber: bill.billNumber,
      periodStart: formatIso(bill.periodStart),
      periodEnd: formatIso(bill.periodEnd),
      issueDate: formatIso(bill.issueDate),
      dueDate: formatIso(bill.dueDate),
      totalAmount: toMoneyString(bill.totalAmount.toString()),
      currency: bill.currency,
      previousReading: bill.previousReading?.toString() ?? null,
      currentReading: bill.currentReading?.toString() ?? null,
      consumption: bill.consumption?.toString() ?? null,
      consumptionUnit: bill.consumptionUnit,
      readingKind: bill.readingKind,
      voided: bill.voidedAt !== null,
      lines: bill.lines.map((l) => ({ lineType: l.lineType, amount: toMoneyString(l.amount.toString()) })),
    };
  }

  /**
   * Corrects what was typed (financial audit, FIN-004). A bill is not an entry of the ledger, so it
   * is edited in place; the audit event names the fields that changed. Provider, contract and
   * currency stay: with another one it is another bill, to void and register again.
   */
  async update(
    householdId: string,
    billId: string,
    input: {
      billNumber?: string;
      periodStart: Date;
      periodEnd: Date;
      issueDate: Date;
      dueDate: Date;
      totalAmount: string;
      previousReading?: string;
      currentReading?: string;
      consumption?: string;
      consumptionUnit?: string;
      readingKind?: ReadingKind;
      lines?: Array<{ description: string; lineType?: string; quantity?: string; unit?: string; unitPrice?: string; amount: string }>;
    },
    actorId?: string,
  ) {
    if (input.periodEnd < input.periodStart) throw new BadRequestException({ messageCode: 'BILL_PERIOD_INVERTED' });
    return this.prisma.$transaction(async (tx) => {
      const found = await this.lockEditable(tx, householdId, billId);
      const { bill } = found;
      assertCurrencyPrecision(input.totalAmount, bill.currency, 'totalAmount');
      for (const line of input.lines ?? []) assertCurrencyPrecision(line.amount, bill.currency, 'lines.amount');
      const total = new Prisma.Decimal(input.totalAmount);
      const totalChanged = !total.equals(bill.totalAmount);
      // Decisions about returned money were taken over the old amount.
      if (totalChanged && bill.adjustments.length > 0) throw new BadRequestException({ messageCode: 'BILL_HAS_DECISIONS' });
      if (total.isNegative() && bill.payments.length > 0) throw new BadRequestException({ messageCode: 'BILL_HAS_PAYMENTS' });

      const consumption =
        input.consumption ??
        (input.previousReading && input.currentReading ? subtract(input.currentReading, input.previousReading).toString() : undefined);
      const decimal = (value?: string) => (value ? new Prisma.Decimal(value) : null);
      const next = {
        billNumber: input.billNumber ?? null,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        issueDate: input.issueDate,
        dueDate: input.dueDate,
        totalAmount: total,
        previousReading: decimal(input.previousReading),
        currentReading: decimal(input.currentReading),
        consumption: decimal(consumption),
        consumptionUnit: input.consumptionUnit ?? null,
        readingKind: input.readingKind ?? null,
      };
      const changedFields = (Object.keys(next) as Array<keyof typeof next>).filter((k) => String(next[k]) !== String(bill[k]));
      await tx.bill.update({ where: { id: billId }, data: next });
      // Lines sent replace the ones typed before; omitted, they stay as they are.
      if (input.lines) await tx.billLine.deleteMany({ where: { billId } });
      await tx.billLine.createMany({
        data: (input.lines ?? []).map((line, index) => ({
          id: newId(),
          billId,
          description: line.description,
          lineType: line.lineType ?? 'OTHER',
          quantity: decimal(line.quantity),
          unit: line.unit,
          unitPrice: decimal(line.unitPrice),
          amount: new Prisma.Decimal(line.amount),
          currency: bill.currency,
          sortOrder: index,
        })),
      });
      // The comparison with the previous bill was about the old figures.
      if (totalChanged) await this.closeAlerts(tx, householdId, billId);
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'bill.updated',
          entityType: 'Bill',
          entityId: billId,
          changedFields,
          changes: auditChanges(bill, next, changedFields),
        },
      });
      return { id: billId, contractId: bill.contractId };
    });
  }

  /** Takes a bill registered by mistake out of every total, keeping it in the history. */
  async voidBill(householdId: string, billId: string, reason: string, actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const { bill } = await this.lockEditable(tx, householdId, billId);
      // Money linked or decided on it would be left pointing at nothing: undo that first.
      if (bill.payments.length > 0) throw new BadRequestException({ messageCode: 'BILL_HAS_PAYMENTS' });
      if (bill.adjustments.length > 0) throw new BadRequestException({ messageCode: 'BILL_HAS_DECISIONS' });
      await tx.bill.update({ where: { id: billId }, data: { voidedAt: new Date(), voidedById: actorId, voidReason: reason.trim() } });
      await this.closeAlerts(tx, householdId, billId);
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'bill.voided',
          changes: auditChanges({ voided: false }, { voided: true }, ['voided']),
          entityType: 'Bill',
          entityId: billId,
          reason: reason.trim(),
        },
      });
      return { id: billId, contractId: bill.contractId };
    });
  }

  private async lockEditable(tx: Prisma.TransactionClient, householdId: string, billId: string) {
    const found = await lockBillStanding(tx, householdId, billId);
    if (!found) throw new NotFoundException({ messageCode: 'BILL_NOT_FOUND' });
    if (found.bill.voidedAt) throw new BadRequestException({ messageCode: 'BILL_VOIDED' });
    return found;
  }

  private async closeAlerts(tx: Prisma.TransactionClient, householdId: string, billId: string) {
    await tx.reviewItem.updateMany({
      where: { householdId, status: { in: ['OPEN', 'SNOOZED'] }, discrepancy: { billId } },
      data: { status: 'RESOLVED', resolvedAt: new Date(), resolution: AUTO_RESOLUTION },
    });
  }

  /** Mapa histórico de um fornecedor: valor, consumo e preço por unidade. */
  async history(householdId: string, providerId: string) {
    // The 36 newest bills (FIN-004), shown oldest first.
    const newest = await this.prisma.bill.findMany({
      where: { householdId, providerId, voidedAt: null },
      include: { lines: true, payments: activePayments(householdId), adjustments: ACTIVE_ADJUSTMENTS },
      orderBy: [{ periodEnd: 'desc' }, { id: 'desc' }],
      take: 36,
    });
    const bills = newest.reverse();

    return bills.map(presentHistoryRow);
  }

  /**
   * Lista navegável das faturas de um fornecedor, da mais recente para a mais antiga
   * (DE-12). A janela de `history` não muda: serve só a comparação e o gráfico.
   */
  async historyPage(householdId: string, providerId: string, cursor?: string | null, limit?: number) {
    const size = pageSize(limit);
    // The cursor only marks a position. It must be a bill of this household and this
    // provider: any other bill would show where it sorts among these bills.
    if (cursor) {
      const owned = await this.prisma.bill.findFirst({
        where: { id: cursor, householdId, providerId },
        select: { id: true },
      });
      if (!owned) return { items: [], nextCursor: null };
    }

    const rows = await this.prisma.bill.findMany({
      where: { householdId, providerId },
      include: { lines: true, payments: activePayments(householdId), adjustments: ACTIVE_ADJUSTMENTS },
      // `id` makes the order total, so a cursor never skips or repeats tied bills.
      orderBy: [{ periodEnd: 'desc' }, { id: 'desc' }],
      ...cursorTake(size, cursor),
    });
    const page = toCursorPage(rows, size);
    return { items: page.items.map(presentHistoryRow), nextCursor: page.nextCursor };
  }

  /**
   * Histórico de consumo de um fornecedor, normalizado por dia (#285): cada fatura,
   * totais por ano e unidade, e a comparação entre faturas seguidas da mesma unidade.
   * Faturas de crédito ficam fora: não são consumo. Uma leitura estimada ou desconhecida
   * não conclui uma variação.
   */
  async consumptionSeries(householdId: string, providerId: string) {
    const rows = await this.prisma.bill.findMany({
      where: { householdId, providerId, voidedAt: null, totalAmount: { gte: 0 } },
      include: { lines: true },
      orderBy: [{ periodEnd: 'asc' }, { id: 'asc' }],
      take: CONSUMPTION_BILL_LIMIT + 1,
    });
    const truncated = rows.length > CONSUMPTION_BILL_LIMIT;
    const bills: NormalizedBill[] = (truncated ? rows.slice(0, CONSUMPTION_BILL_LIMIT) : rows).map((b) => normalizeBill(toSeriesBill(b)));

    // Só faturas seguidas da mesma unidade se comparam: m³ não se compara com kWh.
    const previousByUnit = new Map<string, NormalizedBill>();
    const comparisons: DailyComparison[] = [];
    for (const bill of bills) {
      if (bill.unit === null) continue;
      const previous = previousByUnit.get(bill.unit);
      if (previous) comparisons.push(compareDaily(previous, bill));
      previousByUnit.set(bill.unit, bill);
    }
    return { truncated, bills, years: yearTotals(bills), comparisons };
  }

  /**
   * Decompõe a variação entre duas faturas.
   *
   * Com quantidade `q`, preço `p` e impostos `t`:
   *
   *   Δ total   = (q₁p₁ + t₁) − (q₀p₀ + t₀)
   *   Δ consumo = (q₁ − q₀) × p₀     quanto seria se o preço não mudasse
   *   Δ preço   = (p₁ − p₀) × q₁     quanto seria se o consumo não mudasse
   *   Δ impostos= t₁ − t₀
   *
   * Quando faltam dados, a análise DEGRADA e diz o que não conseguiu concluir.
   * Nunca inventa uma causa.
   */
  async compareBills(
    householdId: string,
    currentBillId: string,
    previousBillId?: string,
  ): Promise<VarianceBreakdown & { current: unknown; previous: unknown }> {
    // A bill is never its own previous bill (senior review, 01 FIN-27).
    if (previousBillId !== undefined && previousBillId === currentBillId) {
      throw new BadRequestException({ messageCode: 'BILL_COMPARE_MISMATCH' });
    }
    const current = await this.prisma.bill.findFirst({
      where: { id: currentBillId, householdId },
      include: { lines: true, provider: { select: { name: true } } },
    });
    if (!current) throw new NotFoundException({ messageCode: 'BILL_NOT_FOUND' });

    const previous = previousBillId
      ? await this.prisma.bill.findFirst({
          where: { id: previousBillId, householdId },
          include: { lines: true, provider: { select: { name: true } } },
        })
      : await this.prisma.bill.findFirst({
          where: {
            householdId,
            providerId: current.providerId,
            // Another contract of the same provider is another service (DOM-007).
            contractId: current.contractId,
            // Amounts in different currencies are never compared.
            currency: current.currency,
            periodEnd: { lt: current.periodEnd },
            // A credit is not a previous consumption to compare with.
            totalAmount: { gte: 0 },
            voidedAt: null,
          },
          include: { lines: true, provider: { select: { name: true } } },
          // The id breaks ties between bills of the same period end, so the choice is stable.
          orderBy: [{ periodEnd: 'desc' }, { id: 'desc' }],
        });

    if (previousBillId) {
      if (!previous) throw new NotFoundException({ messageCode: 'BILL_PREVIOUS_NOT_FOUND' });
      // Senior review 01b FIN-78: an explicit previous bill must be held to the same rules as the automatic
      // choice: same provider, same contract (DOM-007), same currency, earlier, and not a credit.
      if (
        previous.providerId !== current.providerId ||
        previous.contractId !== current.contractId ||
        previous.currency !== current.currency ||
        previous.periodEnd >= current.periodEnd ||
        previous.totalAmount.isNegative()
      ) {
        throw new BadRequestException({ messageCode: 'BILL_COMPARE_MISMATCH' });
      }
    }

    const limitations: string[] = [];

    if (!previous) {
      return {
        totalDelta: '0',
        totalDeltaPercent: '0',
        consumptionEffect: null,
        priceEffect: null,
        taxEffect: null,
        unexplained: null,
        consumptionDelta: null,
        consumptionDeltaPercent: null,
        narrative: textOrCode('BILL_NARR_NO_PREVIOUS'),
        limitations: [textOrCode('BILL_LIMIT_NO_PREVIOUS')],
        current: this.presentBill(current),
        previous: null,
      };
    }

    const totalDelta = subtract(current.totalAmount.toString(), previous.totalAmount.toString());
    const totalDeltaPercent = previous.totalAmount.greaterThan(0)
      ? totalDelta.dividedBy(toDecimal(previous.totalAmount.toString())).times(100)
      : toDecimal('0');

    // Impostos e taxas: somatório das linhas desses tipos.
    const taxOf = (lines: Array<{ lineType: string; amount: Prisma.Decimal }>): string =>
      add(...lines.filter((l) => l.lineType === 'TAX' || l.lineType === 'FIXED_FEE').map((l) => l.amount.toString())).toString();

    const hasLines = current.lines.length > 0 && previous.lines.length > 0;
    // Outros encargos (linhas OTHER, p.ex. uma cobrança pontual) não são tarifa nem consumo:
    // ficam fora da base de preço e aparecem na variação não explicada (#148).
    const otherOf = (lines: Array<{ lineType: string; amount: Prisma.Decimal }>): string =>
      add(...lines.filter((l) => l.lineType === 'OTHER').map((l) => l.amount.toString())).toString();

    const taxCurrent = hasLines ? taxOf(current.lines) : null;
    const taxPrevious = hasLines ? taxOf(previous.lines) : null;
    const otherCurrent = hasLines ? otherOf(current.lines) : null;
    const otherPrevious = hasLines ? otherOf(previous.lines) : null;
    const taxEffect = taxCurrent !== null && taxPrevious !== null ? subtract(taxCurrent, taxPrevious) : null;

    if (!hasLines) {
      limitations.push(textOrCode('BILL_LIMIT_NO_LINES'));
    }

    // Consumo e preço unitário.
    const hasReadings =
      current.consumption !== null &&
      previous.consumption !== null &&
      previous.consumption.greaterThan(0) &&
      current.consumption.greaterThan(0);

    let consumptionEffect: string | null = null;
    let priceEffect: string | null = null;
    let unexplained: string | null = null;

    // Without the lines of both bills the total may hold anything, so nothing is
    // blamed on the unit price (DOM-008).
    if (hasLines && hasReadings) {
      // Base energética: total menos impostos e taxas, quando conhecidos.
      const energyCurrent = subtract(subtract(current.totalAmount.toString(), taxCurrent!), otherCurrent!);
      const energyPrevious = subtract(subtract(previous.totalAmount.toString(), taxPrevious!), otherPrevious!);

      const q1 = toDecimal(current.consumption!.toString());
      const q0 = toDecimal(previous.consumption!.toString());
      const p1 = energyCurrent.dividedBy(q1);
      const p0 = energyPrevious.dividedBy(q0);

      const consumptionDelta = q1.minus(q0).times(p0);
      const priceDelta = p1.minus(p0).times(q1);

      consumptionEffect = toFixedNoNegativeZero(consumptionDelta, 6);
      priceEffect = toFixedNoNegativeZero(priceDelta, 6);

      const attributed = add(consumptionDelta.toString(), priceDelta.toString(), (taxEffect ?? toDecimal('0')).toString());
      unexplained = toFixedNoNegativeZero(subtract(totalDelta.toString(), attributed.toString()), 6);
    } else if (!hasReadings) {
      limitations.push(
        textOrCode(
          current.consumption === null || previous.consumption === null ? 'BILL_LIMIT_NO_READINGS' : 'BILL_LIMIT_NULL_CONSUMPTION',
        ),
      );
    }

    const bothConsumptions = current.consumption !== null && previous.consumption !== null;
    const consumptionDelta = bothConsumptions
      ? toDecimal(current.consumption!.toString()).minus(toDecimal(previous.consumption!.toString()))
      : null;
    const consumptionDeltaPercent =
      consumptionDelta !== null && previous.consumption!.greaterThan(0)
        ? consumptionDelta.dividedBy(toDecimal(previous.consumption!.toString())).times(100)
        : null;

    return {
      totalDelta: toFixedNoNegativeZero(totalDelta, 6),
      totalDeltaPercent: toFixedNoNegativeZero(totalDeltaPercent, 2),
      consumptionDelta: consumptionDelta ? toFixedNoNegativeZero(consumptionDelta, 6) : null,
      consumptionDeltaPercent: consumptionDeltaPercent ? toFixedNoNegativeZero(consumptionDeltaPercent, 2) : null,
      consumptionEffect,
      priceEffect,
      taxEffect: taxEffect ? toFixedNoNegativeZero(taxEffect, 6) : null,
      unexplained,
      narrative: this.buildNarrative({
        providerName: current.provider.name,
        hasLines,
        totalDelta: totalDelta.toString(),
        totalDeltaPercent: totalDeltaPercent.toString(),
        consumptionEffect,
        priceEffect,
        taxEffect: taxEffect ? taxEffect.toString() : null,
        currency: current.currency,
        previousTotal: previous.totalAmount.toString(),
      }),
      limitations,
      current: this.presentBill(current),
      previous: this.presentBill(previous),
    };
  }

  /**
   * Constrói a explicação em texto.
   *
   * A regra é dizer o que os dados suportam e mais nada. Sem leituras, o texto
   * diz que subiu e admite que não sabe porquê.
   */
  private buildNarrative(input: {
    providerName: string;
    hasLines: boolean;
    totalDelta: string;
    totalDeltaPercent: string;
    consumptionEffect: string | null;
    priceEffect: string | null;
    taxEffect: string | null;
    currency: string;
    previousTotal: string;
  }): string {
    const delta = toDecimal(input.totalDelta);
    const percent = toDecimal(input.totalDeltaPercent);

    if (delta.isZero()) {
      return textOrCode('BILL_NARR_SAME', { provider: input.providerName });
    }

    const fromZero = percent.isZero() && toDecimal(input.previousTotal).isZero() && delta.greaterThan(0);
    const parts = [
      textOrCode(fromZero ? 'BILL_NARR_ROSE_FROM_ZERO' : delta.greaterThan(0) ? 'BILL_NARR_ROSE' : 'BILL_NARR_FELL', {
        provider: input.providerName,
        amount: moneyText(delta.abs(), input.currency),
        percent: percentText(percent.abs()),
      }),
    ];

    if (input.consumptionEffect !== null && input.priceEffect !== null) {
      const base = toDecimal(input.previousTotal);
      const pp = (value: string): string =>
        base.greaterThan(0) ? textOrCode('BILL_NARR_POINTS', { value: percentText(toDecimal(value).dividedBy(base).times(100)) }) : '—';

      const consumption = toDecimal(input.consumptionEffect);
      const price = toDecimal(input.priceEffect);

      // Só se nomeia um efeito que existe: um zero não tem direção («menor consumo»).
      const clauses = [
        consumption.isZero()
          ? null
          : textOrCode(consumption.greaterThan(0) ? 'BILL_NARR_CONSUMPTION_UP' : 'BILL_NARR_CONSUMPTION_DOWN', {
              points: pp(input.consumptionEffect),
            }),
        price.isZero()
          ? null
          : textOrCode(price.greaterThan(0) ? 'BILL_NARR_PRICE_UP' : 'BILL_NARR_PRICE_DOWN', {
              points: pp(input.priceEffect),
            }),
      ].filter((c): c is string => c !== null);
      parts.push(
        clauses.length === 2
          ? textOrCode('BILL_NARR_EFFECTS_TWO', { first: clauses[0]!, second: clauses[1]! })
          : clauses.length === 1
            ? textOrCode('BILL_NARR_EFFECTS_ONE', { first: clauses[0]! })
            : textOrCode('BILL_NARR_NO_EFFECT'),
      );

      if (input.taxEffect && !toDecimal(input.taxEffect).isZero()) {
        parts.push(textOrCode('BILL_NARR_TAX', { points: pp(input.taxEffect) }));
      }
    } else if (!input.hasLines) {
      parts.push(textOrCode('BILL_NARR_NO_DECOMPOSITION'));
    } else {
      parts.push(textOrCode('BILL_NARR_NO_METER_READINGS'));
    }

    return parts.join(' ');
  }

  private presentBill(bill: {
    id: string;
    periodStart: Date;
    periodEnd: Date;
    totalAmount: Prisma.Decimal;
    currency: string;
    consumption: Prisma.Decimal | null;
    consumptionUnit: string | null;
    lines: Array<{
      description: string;
      lineType: string;
      quantity: Prisma.Decimal | null;
      unit: string | null;
      unitPrice: Prisma.Decimal | null;
      amount: Prisma.Decimal;
    }>;
  }) {
    return {
      id: bill.id,
      periodStart: formatIso(bill.periodStart),
      periodEnd: formatIso(bill.periodEnd),
      totalAmount: toMoneyString(bill.totalAmount.toString()),
      currency: bill.currency,
      consumption: bill.consumption?.toString() ?? null,
      consumptionUnit: bill.consumptionUnit,
      lines: bill.lines.map((l) => ({
        description: l.description,
        lineType: l.lineType,
        quantity: l.quantity?.toString() ?? null,
        unit: l.unit,
        unitPrice: l.unitPrice?.toFixed(6) ?? null,
        amount: toMoneyString(l.amount.toString()),
      })),
    };
  }

  /**
   * Analisa uma fatura contra o histórico e regista divergências.
   *
   * Determinístico e explicável. Sem IA — ver secção 16 do estudo.
   */
  async analyseBill(householdId: string, billId: string): Promise<{ discrepancies: number }> {
    const comparison = await this.compareBills(householdId, billId);
    const bill = await this.prisma.bill.findFirstOrThrow({
      where: { id: billId, householdId },
      include: { provider: { select: { name: true } } },
    });

    if (bill.totalAmount.isNegative()) return { discrepancies: 0 };

    const percent = toDecimal(comparison.totalDeltaPercent);
    const threshold = toDecimal(VARIANCE_ALERT_THRESHOLD_PERCENT);

    // Against a previous bill of zero there is no percentage: any amount owed now is a variance.
    const fromZero = percent.isZero() && toDecimal(comparison.totalDelta).greaterThan(0);
    if (!fromZero && percent.abs().lessThanOrEqualTo(threshold)) {
      return { discrepancies: 0 };
    }

    const increased = fromZero || percent.greaterThan(0);
    const alertType = alertTypeFor({ increased, ...comparison });

    const discrepancyId = newId();

    const raised = await this.prisma.$transaction(async (tx) => {
      // One alert per bill and rule. The row lock serialises concurrent analyses;
      // an existing alert (even resolved or dismissed) is never raised again.
      await tx.$queryRaw`SELECT id FROM finance.bills WHERE id = ${billId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const existing = await tx.discrepancy.count({
        where: { householdId, billId, detectedByRule: 'bill-variance-decomposition' },
      });
      if (existing > 0) return false;

      await tx.discrepancy.create({
        data: {
          id: discrepancyId,
          householdId,
          billId,
          type: alertType,
          severity: increased ? 'HIGH' : 'LOW',
          title: textOrCode(fromZero ? 'BILL_ALERT_TITLE_FROM_ZERO' : increased ? 'BILL_ALERT_TITLE_UP' : 'BILL_ALERT_TITLE_DOWN', {
            provider: bill.provider.name,
            percent: percentText(percent.abs(), 0),
          }),
          explanation: comparison.narrative,
          evidence: {
            billId,
            totalDelta: comparison.totalDelta,
            consumptionEffect: comparison.consumptionEffect,
            priceEffect: comparison.priceEffect,
            taxEffect: comparison.taxEffect,
            unexplained: comparison.unexplained,
            limitations: comparison.limitations,
            thresholdPercent: threshold.toString(),
          },
          actualAmount: bill.totalAmount,
          deltaAmount: new Prisma.Decimal(comparison.totalDelta),
          deltaPercent: fromZero ? null : new Prisma.Decimal(comparison.totalDeltaPercent),
          currency: bill.currency,
          detectedByRule: 'bill-variance-decomposition',
          ruleVersion: 1,
        },
      });

      await tx.reviewItem.create({
        data: {
          id: newId(),
          householdId,
          kind: 'DISCREPANCY',
          severity: increased ? 'HIGH' : 'LOW',
          title: textOrCode(fromZero ? 'BILL_ALERT_FROM_ZERO' : increased ? 'BILL_ALERT_ROSE' : 'BILL_ALERT_FELL', {
            provider: bill.provider.name,
            percent: percentText(percent.abs(), 0),
          }),
          description: comparison.narrative,
          financialImpact: new Prisma.Decimal(comparison.totalDelta).abs(),
          currency: bill.currency,
          subjectType: 'Bill',
          subjectId: billId,
          discrepancyId,
        },
      });
      return true;
    });

    // Reports what was raised, not what was analysed: an alert that already existed is not a new one.
    return { discrepancies: raised ? 1 : 0 };
  }
}
