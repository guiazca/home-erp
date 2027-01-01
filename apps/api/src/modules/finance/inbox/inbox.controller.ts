import { householdToday } from '../../../shared/household-today';
import { Body, Controller, Get, Injectable, Logger, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { IsBoolean, IsEnum, IsIn, IsOptional, IsString, Length } from 'class-validator';
import type { Prisma, ReviewItemStatus } from '@prisma/client';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { RecurringService } from '../recurring/recurring.service';
import { ContractAuditService } from '../contracts/contract-audit.service';
import { BenefitCardsService } from '../benefit-cards/benefit-cards.service';
import { expiringBalanceCopy } from '../benefit-cards/benefit-expiry';
import { textOrCode } from '../../../shared/error-catalog';
import { Auth, HouseholdId } from '../../../platform/auth/session.guard';
import { hiddenAccountIds, seesEveryHolder, SHARED_ONLY_VIEW, type Viewer } from '../../../platform/visibility/holder-visibility';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';
import { formatIso } from '../../../shared/dates';
import { UUID_RE, newId } from '../../../shared/id';
import { toMoneyString } from '../../../shared/money';
import { IsCivilDate } from '../../../shared/validation';
import { divergenceReadModels, type DivergenceSource } from './divergence-context';
import { ownSubjectKeys, visibleSubject } from './subject-scope';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditStamp } from '../../../platform/audit/audit-event';
import { COUNTED_STATUS } from '../ledger/counted-movements';

/**
 * Financial Inbox.
 *
 * O elemento central da experiência: o utilizador não procura problemas
 * espalhados pelo sistema — o sistema traz os problemas até ele.
 *
 * Regra vinculativa: um alerta sem causa provável e sem evidência NÃO é
 * entregue. A fadiga de alertas mata este produto; ver secção 17 do estudo.
 */
@Injectable()
export class InboxService {
  private readonly logger = new Logger(InboxService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly recurring: RecurringService,
    private readonly contractAudit?: ContractAuditService,
    private readonly benefits?: BenefitCardsService,
  ) {}

  /** Pendência visível ao utilizador; oculta = 404 (ADR-0050). */
  async assertItemVisible(householdId: string, id: string, viewer: Viewer): Promise<void> {
    const vis = await this.visibilityWhere(householdId, viewer);
    const item = await this.prisma.reviewItem.findFirst({ where: { id, householdId, AND: [vis] }, select: { id: true } });
    if (!item) throw new NotFoundException({ messageCode: 'INBOX_PENDING_NOT_FOUND' });
  }

  /**
   * Pendências cujo assunto é uma conta ou um movimento oculto para o utilizador ficam de fora
   * (ADR-0050). Pendências sem assunto e de obrigações do agregado continuam visíveis.
   */
  private async visibilityWhere(householdId: string, viewer: Viewer): Promise<Prisma.ReviewItemWhereInput> {
    if (seesEveryHolder(viewer)) return {};
    const hiddenAccounts = await hiddenAccountIds(this.prisma, householdId, viewer);
    const hiddenTx = hiddenAccounts.length
      ? (
          await this.prisma.posting.findMany({
            where: { accountId: { in: hiddenAccounts }, transaction: { householdId } },
            select: { transactionId: true },
            distinct: ['transactionId'],
          })
        ).map((p) => p.transactionId)
      : [];
    return {
      AND: [
        { OR: [{ subjectId: null }, { subjectType: { notIn: ['FinancialAccount'] } }, { subjectId: { notIn: hiddenAccounts } }] },
        { OR: [{ subjectId: null }, { subjectType: { notIn: ['Transaction'] } }, { subjectId: { notIn: hiddenTx } }] },
      ],
    };
  }

  /** Uma página da fila, pela ordem de prioridade. O cursor tem de ser uma pendência deste household. */
  async list(
    householdId: string,
    viewer: Viewer,
    status: 'OPEN' | 'RESOLVED' | 'ALL' = 'OPEN',
    filters: { cursor?: string; limit?: number } = {},
  ) {
    const today = await householdToday(this.prisma, householdId);
    const limit = Math.min(filters.limit ?? 50, 200);

    const statusFilter: Prisma.ReviewItemWhereInput =
      status === 'ALL'
        ? {}
        : status === 'OPEN'
          ? {
              OR: [
                { status: 'OPEN' },
                // Adiados voltam a aparecer quando o prazo passa.
                { status: 'SNOOZED', snoozedUntil: { lte: today } },
              ],
            }
          : { status: 'RESOLVED' };

    if (filters.cursor) {
      const owned = await this.prisma.reviewItem.findFirst({
        where: { id: filters.cursor, householdId },
        select: { id: true },
      });
      if (!owned) return { items: [], nextCursor: null };
    }

    const vis = await this.visibilityWhere(householdId, viewer);
    const rows = await this.prisma.reviewItem.findMany({
      // The cursor row may have left the filter since the previous page (resolved,
      // snoozed). It stays in the query so that `skip: 1` drops it, not the next row.
      where: filters.cursor
        ? { householdId, AND: [vis], OR: [{ AND: [statusFilter] }, { id: filters.cursor }] }
        : { householdId, AND: [vis], ...statusFilter },
      include: { discrepancy: true },
      // `id` makes the order total: without it the cursor skips and repeats tied rows.
      orderBy: [{ severity: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(filters.cursor ? { cursor: { id: filters.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;

    // Context and group are read from the stored records. The group size counts the open
    // alerts the viewer can see, across pages, so the question is asked once per group.
    const { models, sizes } = await this.divergenceReads(householdId, viewer, today, page);
    // The subject reference is stored without a foreign key: show it only if this household owns it.
    const ownSubjects = await ownSubjectKeys(this.prisma, householdId, page);

    const items = page.map((item) => ({
      context: models.get(item.id)?.context ?? null,
      group: models.has(item.id) ? { key: models.get(item.id)!.groupKey, size: sizes.get(models.get(item.id)!.groupKey) ?? 1 } : null,
      id: item.id,
      kind: item.kind,
      severity: item.severity,
      title: item.title,
      description: item.description,
      financialImpact: item.financialImpact ? toMoneyString(item.financialImpact.toString()) : null,
      currency: item.currency,
      status: item.status,
      answer: item.answer,
      answeredAt: item.answeredAt ? item.answeredAt.toISOString() : null,
      snoozedUntil: item.snoozedUntil ? formatIso(item.snoozedUntil) : null,
      createdAt: item.createdAt.toISOString(),
      subject: visibleSubject(item, ownSubjects),
      // A evidência é obrigatória para o item poder ser accionado.
      evidence: item.discrepancy
        ? {
            explanation: item.discrepancy.explanation,
            detectedByRule: item.discrepancy.detectedByRule,
            ruleVersion: item.discrepancy.ruleVersion,
            expectedAmount: item.discrepancy.expectedAmount?.toString() ?? null,
            actualAmount: item.discrepancy.actualAmount?.toString() ?? null,
            deltaAmount: item.discrepancy.deltaAmount?.toString() ?? null,
            deltaPercent: item.discrepancy.deltaPercent?.toString() ?? null,
            detail: item.discrepancy.evidence,
          }
        : null,
    }));

    return { items, nextCursor: hasMore ? page[page.length - 1]!.id : null };
  }

  async counts(householdId: string, viewer: Viewer) {
    const today = await householdToday(this.prisma, householdId);
    const vis = await this.visibilityWhere(householdId, viewer);
    const [open, high] = await Promise.all([
      this.prisma.reviewItem.count({
        where: {
          householdId,
          AND: [vis],
          OR: [{ status: 'OPEN' }, { status: 'SNOOZED', snoozedUntil: { lte: today } }],
        },
      }),
      this.prisma.reviewItem.count({
        where: {
          householdId,
          severity: 'HIGH',
          AND: [vis],
          OR: [{ status: 'OPEN' }, { status: 'SNOOZED', snoozedUntil: { lte: today } }],
        },
      }),
    ]);
    return { open, high };
  }

  async resolve(householdId: string, id: string, action: 'RESOLVED' | 'DISMISSED', resolution: string | undefined, actorId: string) {
    const item = await this.prisma.reviewItem.findFirst({ where: { id, householdId } });
    if (!item) throw new NotFoundException({ messageCode: 'INBOX_ITEM_NOT_FOUND' });

    return this.prisma.$transaction(async (tx) => {
      // Conditional on the state: an item already resolved or dismissed is not closed again.
      const { count } = await tx.reviewItem.updateMany({
        where: { id, householdId, status: { in: ['OPEN', 'SNOOZED'] } },
        data: { status: action, resolvedAt: new Date(), resolvedBy: actorId, resolution },
      });
      if (count === 0) throw new ConflictException({ messageCode: 'INBOX_ITEM_NOT_OPEN' });
      const updated = await tx.reviewItem.findUniqueOrThrow({ where: { id } });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: `inbox.${action.toLowerCase()}`,
          entityType: 'ReviewItem',
          entityId: id,
          reason: resolution ?? null,
        },
      });
      return updated;
    });
  }

  /**
   * Guarda o motivo que o utilizador escolheu para uma divergência. Fica auditado e
   * não toca no débito, na fatura, no contrato nem nos montantes. «Não sei» deixa o
   * alerta aberto: a investigação continua.
   */
  async answer(
    householdId: string,
    id: string,
    answer: ReviewAnswer,
    note: string | undefined,
    actorId: string,
    options: { viewer?: Viewer; applyToGroup?: boolean } = {},
  ) {
    const why = note?.trim() || null;
    if (answer === 'OTHER' && !why) {
      throw new BadRequestException({ messageCode: 'INBOX_REASON_REQUIRED' });
    }
    if (options.applyToGroup && !options.viewer) {
      throw new Error('applyToGroup needs the viewer: group members are filtered by visibility');
    }
    // Members are chosen before the transaction; each one is still checked by its conditional update.
    const memberIds = options.applyToGroup ? await this.groupMembers(householdId, id, options.viewer!) : [id];

    return this.prisma.$transaction(async (tx) => {
      const item = await tx.reviewItem.findFirst({
        where: { id, householdId },
        select: { id: true, discrepancyId: true, status: true },
      });
      if (!item) throw new NotFoundException({ messageCode: 'INBOX_ITEM_NOT_FOUND' });
      if (!item.discrepancyId) {
        throw new BadRequestException({ messageCode: 'INBOX_REASON_NOT_ALLOWED' });
      }
      if (item.status !== 'OPEN' && item.status !== 'SNOOZED') {
        throw new BadRequestException({ messageCode: 'INBOX_ALERT_CLOSED' });
      }

      const keepsOpen = answer === 'DONT_KNOW';
      const now = new Date();
      const applied: string[] = [];
      for (const targetId of memberIds) {
        // Conditional on the status: a member resolved meanwhile by someone else is left as it is.
        const { count } = await tx.reviewItem.updateMany({
          where: { id: targetId, householdId, status: { in: ['OPEN', 'SNOOZED'] } },
          data: keepsOpen
            ? { answer, answeredAt: now, resolution: why }
            : { answer, answeredAt: now, status: 'RESOLVED', resolvedAt: now, resolvedBy: actorId, resolution: why },
        });
        if (count === 0) {
          if (targetId === id) throw new ConflictException({ messageCode: 'INBOX_ALERT_CHANGED' });
          continue;
        }
        applied.push(targetId);
        await tx.auditEvent.create({
          data: {
            ...auditStamp(),
            householdId,
            actorType: actorTypeOf(actorId),
            actorId,
            action: 'inbox.answered',
            entityType: 'ReviewItem',
            entityId: targetId,
            reason: why ? `${answer}: ${why}` : answer,
          },
        });
      }
      return { id, answer, status: keepsOpen ? item.status : 'RESOLVED', applied: applied.length };
    });
  }

  /**
   * The open divergence alerts the viewer can see, with their context and group. Used for
   * the page (context, group) and for the group sizes, which count across pages.
   */
  private async divergenceReads(
    householdId: string,
    viewer: Viewer,
    today: Date,
    page: Array<{
      id: string;
      currency: string | null;
      subjectType: string | null;
      subjectId: string | null;
      discrepancy: DivergenceSource['discrepancy'] | null;
    }>,
  ) {
    const vis = await this.visibilityWhere(householdId, viewer);
    const open = await this.prisma.reviewItem.findMany({
      where: {
        householdId,
        kind: 'DISCREPANCY',
        AND: [vis],
        OR: [{ status: 'OPEN' }, { status: 'SNOOZED', snoozedUntil: { lte: today } }],
      },
      include: { discrepancy: true },
    });
    const isSource = (r: { discrepancy: DivergenceSource['discrepancy'] | null }): r is { discrepancy: DivergenceSource['discrepancy'] } =>
      r.discrepancy !== null;
    const sources = [...open, ...page].filter(isSource);
    const models = await divergenceReadModels(this.prisma, householdId, sources as DivergenceSource[]);

    const sizes = new Map<string, number>();
    for (const o of open) {
      const key = models.get(o.id)?.groupKey;
      if (key) sizes.set(key, (sizes.get(key) ?? 0) + 1);
    }
    return { models, sizes };
  }

  /** The open alerts of the target's group that the viewer can see; the target is always first. */
  private async groupMembers(householdId: string, id: string, viewer: Viewer): Promise<string[]> {
    const today = await householdToday(this.prisma, householdId);
    const { models } = await this.divergenceReads(householdId, viewer, today, []);
    const target = models.get(id);
    if (!target) return [id];
    const members = [...models.entries()]
      .filter(([memberId, m]) => memberId !== id && m.groupKey === target.groupKey)
      .map(([memberId]) => memberId);
    return [id, ...members];
  }

  async snooze(householdId: string, id: string, until: Date, actorId: string) {
    const item = await this.prisma.reviewItem.findFirst({ where: { id, householdId } });
    if (!item) throw new NotFoundException({ messageCode: 'INBOX_ITEM_NOT_FOUND' });

    // Only an open or already snoozed item can be snoozed: a closed one must not reappear as open.
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.reviewItem.updateMany({
        where: { id, householdId, status: { in: ['OPEN', 'SNOOZED'] } },
        data: { status: 'SNOOZED', snoozedUntil: until },
      });
      if (count === 0) throw new ConflictException({ messageCode: 'INBOX_ITEM_NOT_OPEN' });
      // A date already gone would snooze nothing. The refusal rolls the change back.
      if (until < (await householdToday(tx, householdId))) {
        throw new BadRequestException({ messageCode: 'INBOX_SNOOZE_DATE_PAST' });
      }
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'inbox.snoozed',
          entityType: 'ReviewItem',
          entityId: id,
        },
      });
      return tx.reviewItem.findUniqueOrThrow({ where: { id } });
    });
  }

  /**
   * Corre as verificações determinísticas e alimenta a fila.
   *
   * Sem IA. Regras identificadas e versionadas, resultado reproduzível.
   */
  async runChecks(householdId: string): Promise<{
    missingCharges: number;
    uncategorized: number;
    contractDivergences: number;
    benefitValidity: number;
  }> {
    const missingCharges = await this.recurring.detectMissingCharges(householdId);
    const contractDivergences = this.contractAudit ? (await this.contractAudit.sweep(householdId)).created : 0;

    const uncategorized = await this.flagUncategorized(householdId);
    const benefitValidity = this.benefits ? await this.flagBenefitValidity(householdId) : 0;

    return { missingCharges, uncategorized, contractDivergences, benefitValidity };
  }

  /**
   * Corre as verificações automáticas de todos os dias (alertas da central). Não cria pendências
   * de categorização. Cada verificação corre à parte: a que falha não impede as outras e fica em
   * `failed`, para o agendador não marcar o dia como feito. A validade dos saldos não volta a criar
   * o que a pessoa já dispensou (qualquer estado conta como existente).
   */
  async runScheduledChecks(householdId: string): Promise<{
    missingCharges: number;
    contractDivergences: number;
    benefitValidity: number;
    failed: string[];
  }> {
    const failed: string[] = [];
    const attempt = async <T>(name: string, run: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await run();
      } catch (error) {
        failed.push(name);
        // Only the name of the error: its message may carry private data.
        this.logger.warn(JSON.stringify({ msg: 'finance_check_failed', check: name, error: (error as Error).name }));
        return fallback;
      }
    };
    const missingCharges = await attempt('missing-charges', () => this.recurring.detectMissingCharges(householdId), 0);
    const contractDivergences = await attempt(
      'contract-sweep',
      async () => (this.contractAudit ? (await this.contractAudit.sweep(householdId)).created : 0),
      0,
    );
    const benefitValidity = await attempt(
      'benefit-validity',
      () => (this.benefits ? this.flagBenefitValidity(householdId, { anyStatus: true }) : Promise.resolve(0)),
      0,
    );
    return { missingCharges, contractDivergences, benefitValidity, failed };
  }

  /**
   * Um item por cartão e dia de validade que entra na janela de aviso. Não se
   * repete enquanto o item estiver por resolver ou adiado (issue #287).
   * With `anyStatus` (the automatic checks), a dismissed or resolved item also counts: it is not raised again.
   */
  private async flagBenefitValidity(householdId: string, options: { anyStatus?: boolean } = {}): Promise<number> {
    let created = 0;
    for (const expiring of await this.benefits!.expiringValidity(householdId, SHARED_ONLY_VIEW)) {
      const copy = expiringBalanceCopy({
        cardName: expiring.cardName,
        amount: expiring.amount,
        currency: expiring.currency,
        validUntil: expiring.validUntil,
      });
      // The key identifies the alert whatever the language of its title (FIN-17).
      const dedupeKey = `benefit-validity:${expiring.cardId}:${expiring.validUntil}`;
      const inserted = await this.prisma.$transaction(async (tx) => {
        // Serialises the check and the insert for this household: two runs cannot both create it.
        await tx.$queryRaw`SELECT id FROM core.households WHERE id = ${householdId}::uuid FOR UPDATE`;
        const open: { in: ReviewItemStatus[] } = { in: ['OPEN', 'SNOOZED'] };
        const status = options.anyStatus ? undefined : open;
        const existing = await tx.reviewItem.findFirst({
          where: { householdId, kind: 'BENEFIT_VALIDITY', dedupeKey, status },
          select: { id: true },
        });
        if (existing) return false;
        // Alerts created before the key existed are recognised by their title, once.
        const legacyTitle = textOrCode('INBOX_BENEFIT_VALIDITY_LEGACY_TITLE', {
          validUntil: expiring.validUntil,
          cardName: expiring.cardName,
        });
        const legacy = await tx.reviewItem.findFirst({
          where: {
            householdId,
            kind: 'BENEFIT_VALIDITY',
            dedupeKey: null,
            subjectId: expiring.cardId,
            title: { in: [copy.title, legacyTitle] },
            status,
          },
          select: { id: true },
        });
        if (legacy) return false;

        await tx.reviewItem.create({
          data: {
            id: newId(),
            householdId,
            kind: 'BENEFIT_VALIDITY',
            severity: 'MEDIUM',
            title: copy.title,
            description: copy.description,
            financialImpact: expiring.amount,
            currency: expiring.currency,
            subjectType: 'FinancialAccount',
            subjectId: expiring.cardId,
            dedupeKey,
          },
        });
        return true;
      });
      if (inserted) created += 1;
    }
    return created;
  }

  /**
   * Cria itens para transações sem categoria, da mais recente para a mais antiga,
   * até UNCATEGORIZED_RUN_LIMIT itens por verificação. Lê em lotes por cursor, para
   * que nenhuma transação fique de fora por já ter um item (as primeiras do lote).
   */
  /**
   * Fecha os alertas «Por categorizar» cujo movimento já foi categorizado ou anulado
   * (senior review, 01b FIN-39). Corre a cada verificação.
   */
  private async closeSettledUncategorized(householdId: string): Promise<number> {
    const open = await this.prisma.reviewItem.findMany({
      where: { householdId, kind: 'UNCATEGORIZED', status: { in: ['OPEN', 'SNOOZED'] } },
      select: { id: true, subjectId: true },
    });
    if (open.length === 0) return 0;
    const subjects = open.map((item) => item.subjectId).filter((id): id is string => id !== null);
    const stillUncategorized = new Set(
      (
        await this.prisma.transaction.findMany({
          where: {
            householdId,
            id: { in: subjects },
            status: COUNTED_STATUS,
            postings: { none: { categoryId: { not: null } } },
          },
          select: { id: true },
        })
      ).map((t) => t.id),
    );
    const settled = open.filter((item) => item.subjectId === null || !stillUncategorized.has(item.subjectId)).map((item) => item.id);
    if (settled.length === 0) return 0;
    return this.prisma.$transaction(async (tx) => {
      let closed = 0;
      for (const id of settled) {
        // Conditional on the status: one closed by a person meanwhile keeps their answer.
        const { count } = await tx.reviewItem.updateMany({
          where: { id, householdId, status: { in: ['OPEN', 'SNOOZED'] } },
          data: { status: 'RESOLVED', resolvedAt: new Date(), resolution: textOrCode('INBOX_UNCATEGORIZED_SETTLED') },
        });
        if (count === 0) continue;
        await tx.auditEvent.create({
          data: {
            ...auditStamp(),
            householdId,
            actorType: 'SYSTEM',
            action: 'inbox.auto_resolved',
            entityType: 'ReviewItem',
            entityId: id,
          },
        });
        closed += 1;
      }
      return closed;
    });
  }

  private async flagUncategorized(householdId: string): Promise<number> {
    await this.closeSettledUncategorized(householdId);
    let created = 0;
    let after: string | undefined;
    while (created < UNCATEGORIZED_RUN_LIMIT) {
      const batch = await this.prisma.transaction.findMany({
        where: {
          householdId,
          status: COUNTED_STATUS,
          kind: { in: ['EXPENSE', 'INCOME'] },
          postings: { none: { categoryId: { not: null } } },
        },
        select: { id: true, description: true, date: true },
        orderBy: [{ date: 'desc' }, { id: 'desc' }],
        take: UNCATEGORIZED_BATCH,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      });
      if (batch.length === 0) break;
      after = batch[batch.length - 1]!.id;

      const flagged = new Set(
        (
          await this.prisma.reviewItem.findMany({
            where: {
              householdId,
              kind: 'UNCATEGORIZED',
              subjectId: { in: batch.map((tx) => tx.id) },
            },
            select: { subjectId: true },
          })
        ).map((item) => item.subjectId),
      );

      for (const tx of batch) {
        if (flagged.has(tx.id)) continue;
        if (created >= UNCATEGORIZED_RUN_LIMIT) break;

        // Check and insert under the household lock, so two runs cannot both flag the same movement (FIN-17).
        const inserted = await this.prisma.$transaction(async (db) => {
          await db.$queryRaw`SELECT id FROM core.households WHERE id = ${householdId}::uuid FOR UPDATE`;
          // Any status counts: a dismissed or resolved alert is not raised again for the same movement.
          const already = await db.reviewItem.findFirst({
            where: { householdId, kind: 'UNCATEGORIZED', subjectId: tx.id },
            select: { id: true },
          });
          if (already) return false;
          await db.reviewItem.create({
            data: {
              id: newId(),
              householdId,
              kind: 'UNCATEGORIZED',
              severity: 'LOW',
              title: textOrCode('INBOX_UNCATEGORIZED_TITLE', { description: tx.description }),
              description: textOrCode('INBOX_UNCATEGORIZED_DESCRIPTION', { date: formatIso(tx.date) }),
              subjectType: 'Transaction',
              subjectId: tx.id,
            },
          });
          return true;
        });
        if (inserted) created += 1;
      }
    }
    return created;
  }
}

/** Itens novos de transações sem categoria por verificação. */
const UNCATEGORIZED_RUN_LIMIT = 200;
/** Transações lidas por consulta ao verificar transações sem categoria. */
const UNCATEGORIZED_BATCH = 100;

export class ResolveDto {
  @IsEnum(['RESOLVED', 'DISMISSED'] as const) action!: 'RESOLVED' | 'DISMISSED';
  @IsOptional() @IsString() @Length(0, 500) resolution?: string;
}

export class SnoozeDto {
  @IsCivilDate() until!: string;
}

/** Motivos que o utilizador pode escolher para uma divergência (issue #286). */
export const REVIEW_ANSWERS = [
  'CONTRACT_CHANGE',
  'HIGHER_CONSUMPTION',
  'UNDUE_CHARGE',
  'PERIOD_SETTLEMENT',
  'EXCEPTIONAL_EXPENSE',
  'DONT_KNOW',
  'OTHER',
] as const;
export type ReviewAnswer = (typeof REVIEW_ANSWERS)[number];

export class AnswerDto {
  @IsIn(REVIEW_ANSWERS) answer!: ReviewAnswer;
  @IsOptional() @IsString() @Length(0, 500) note?: string;
  /** Also answers the other open alerts of the same group (same contract and kind). */
  @IsOptional() @IsBoolean() applyToGroup?: boolean;
}

@Controller('finance/inbox')
export class InboxController {
  constructor(private readonly inbox: InboxService) {}

  @Get()
  list(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Query('status') status?: 'OPEN' | 'RESOLVED' | 'ALL',
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    // No query value is rejected with 400: an unknown status or a malformed cursor
    // yields an empty page (same as a cursor from another household).
    if (status && !['OPEN', 'RESOLVED', 'ALL'].includes(status)) return { items: [], nextCursor: null };
    if (cursor && !UUID_RE.test(String(cursor))) return { items: [], nextCursor: null };
    const parsedLimit = Number(limit);
    return this.inbox.list(householdId, auth, status ?? 'OPEN', {
      cursor: cursor || undefined,
      limit: Number.isInteger(parsedLimit) && parsedLimit >= 1 ? parsedLimit : undefined,
    });
  }

  @Get('counts')
  counts(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext) {
    return this.inbox.counts(householdId, auth);
  }

  @Post('run-checks')
  runChecks(@HouseholdId() householdId: string) {
    return this.inbox.runChecks(householdId);
  }

  @Patch(':id/resolve')
  async resolve(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveDto,
  ) {
    await this.inbox.assertItemVisible(householdId, id, auth);
    return this.inbox.resolve(householdId, id, dto.action, dto.resolution, auth.userId);
  }

  @Patch(':id/answer')
  async answer(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AnswerDto,
  ) {
    // An alert about a hidden account is not answerable from here (ADR-0050): 404, as for resolve.
    await this.inbox.assertItemVisible(householdId, id, auth);
    return this.inbox.answer(householdId, id, dto.answer, dto.note, auth.userId, {
      viewer: auth,
      applyToGroup: dto.applyToGroup === true,
    });
  }

  @Patch(':id/snooze')
  async snooze(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SnoozeDto,
  ) {
    await this.inbox.assertItemVisible(householdId, id, auth);
    return this.inbox.snooze(householdId, id, new Date(dto.until), auth.userId);
  }
}
