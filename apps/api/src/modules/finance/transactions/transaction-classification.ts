import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { assertPerson } from '../../../platform/people/assert-person';
import { auditChanges, auditStamp } from '../../../platform/audit/audit-event';
import { actorTypeOf } from '../../../shared/audit-actor';
import { newId } from '../../../shared/id';
import { firstMatchingRule, matchesRule, proposePattern } from '../categorization/rule-matcher';
import { RULE_ORDER } from '../categorization/rule-order';
import { COUNTED_STATUS } from '../ledger/counted-movements';

/** Most recent movements counted when proposing a rule (a suggestion, not a listing). */
const SIMILAR_ANALYSIS_LIMIT = 2000;

/** Classifying a recorded movement. No amount, date or account changes here. */
export class TransactionClassification {
  constructor(private readonly prisma: PrismaService) {}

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
        status: true,
        postings: { select: { id: true, categoryId: true } },
      },
    });
    if (!transaction) throw new NotFoundException({ messageCode: 'TRANSACTION_NOT_FOUND' });
    if (transaction.kind !== 'EXPENSE' && transaction.kind !== 'INCOME') {
      throw new BadRequestException({ messageCode: 'TRANSACTION_CATEGORY_ONLY_EXPENSE_INCOME' });
    }
    // A cancelled movement is history: its category is not changed after the fact (FIN-04).
    if (transaction.status === 'CANCELLED') {
      throw new BadRequestException({ messageCode: 'TRANSACTION_CATEGORY_CANCELLED' });
    }
    const posting = transaction.postings.find((p) => p.categoryId !== null);
    if (!posting) throw new BadRequestException({ messageCode: 'TRANSACTION_CATEGORY_ENTRY_MISSING' });

    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, householdId },
      select: { id: true, name: true, type: true, isArchived: true },
    });
    if (!category) throw new NotFoundException({ messageCode: 'TRANSACTION_CATEGORY_NOT_FOUND' });
    if (category.isArchived) throw new BadRequestException({ messageCode: 'TRANSACTION_CATEGORY_ARCHIVED' });
    if (category.type !== transaction.kind) {
      throw new BadRequestException(
        transaction.kind === 'EXPENSE'
          ? { messageCode: 'TRANSACTION_CATEGORY_EXPENSE_TYPE_MISMATCH' }
          : { messageCode: 'TRANSACTION_CATEGORY_INCOME_TYPE_MISMATCH' },
      );
    }
    const changed = await this.prisma.$transaction(async (tx) => {
      // Same row lock as a refund: a purchase and its refunds stay in one category.
      // The status is read with the lock: a cancel may have run since the check above (FIN-017).
      const [current] = await tx.$queryRaw<
        Array<{ status: string }>
      >`SELECT status FROM finance.transactions WHERE id = ${transactionId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      if (current?.status === 'CANCELLED') throw new BadRequestException({ messageCode: 'TRANSACTION_CATEGORY_CANCELLED' });
      // The previous category is read after the lock (CON-012, ADR-0027): a change
      // that ran first is what this one replaces and what its audit event says.
      const previous = await tx.posting.findUniqueOrThrow({
        where: { id: posting.id },
        select: { categoryId: true, category: { select: { name: true } } },
      });
      if (previous.categoryId === category.id) return false;
      const linked = await tx.transaction.count({
        where: {
          householdId,
          OR: [
            { id: transactionId, reversalOfId: { not: null } },
            { reversalOfId: transactionId, status: COUNTED_STATUS },
          ],
        },
      });
      if (linked > 0) {
        throw new BadRequestException({ messageCode: 'TRANSACTION_CATEGORY_LOCKED_REFUND' });
      }
      // A revision keeps the category it replaces, as cancellation does, so the history is rebuildable.
      const revisionCount = await tx.transactionRevision.count({ where: { transactionId } });
      await tx.transactionRevision.create({
        data: {
          id: newId(),
          transactionId,
          revision: revisionCount + 1,
          previousState: { postingId: posting.id, categoryId: previous.categoryId },
          reason: 'recategorized',
          actorType: actorTypeOf(actorId),
          actorId,
        },
      });
      await tx.posting.update({ where: { id: posting.id }, data: { categoryId: category.id } });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'transaction.recategorized',
          entityType: 'Transaction',
          entityId: transactionId,
          changedFields: ['categoryId'],
          changes: auditChanges({ categoryId: previous.categoryId }, { categoryId: category.id }, ['categoryId']),
          // Identifiers first, so the event still says which categories it meant after a rename.
          reason: `Categoria: ${previous.categoryId ?? '—'} (${previous.category?.name ?? '—'}) → ${category.id} (${category.name})`,
        },
      });
      return true;
    });
    return { id: transactionId, categoryId, changed };
  }

  /** Who answers for this expense. Descriptive only: no amount, date or account changes. */
  async setResponsible(householdId: string, transactionId: string, personId: string | null, actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM finance.transactions WHERE id = ${transactionId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      const found = await tx.transaction.findFirst({
        where: { id: transactionId, householdId },
        select: { responsiblePersonId: true },
      });
      if (!found) throw new NotFoundException({ messageCode: 'TRANSACTION_NOT_FOUND' });
      if (personId) await assertPerson(tx, householdId, personId, found.responsiblePersonId);
      if (found.responsiblePersonId === personId) return { id: transactionId, changed: false };
      await tx.transaction.update({ where: { id: transactionId }, data: { responsiblePersonId: personId } });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(actorId),
          actorId,
          action: 'transaction.responsible_changed',
          entityType: 'Transaction',
          entityId: transactionId,
          changedFields: ['responsiblePersonId'],
          changes: auditChanges(found, { responsiblePersonId: personId }, ['responsiblePersonId']),
          reason: `responsiblePersonId: ${found.responsiblePersonId ?? '—'} → ${personId ?? '—'}`,
        },
      });
      return { id: transactionId, changed: true };
    });
  }

  /**
   * Propõe uma regra de categorização a partir de uma transação já categorizada.
   * Só calcula a proposta: criar a regra exige confirmação humana
   * (POST /finance/categorization/rules) e nunca altera transações existentes.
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
    if (!transaction) throw new NotFoundException({ messageCode: 'TRANSACTION_NOT_FOUND' });
    const categoryId = transaction.postings.find((p) => p.categoryId !== null)?.categoryId ?? null;
    const pattern = proposePattern(transaction.description);
    if (!categoryId || !pattern) return { proposal: null };

    const rules = await this.prisma.categorizationRule.findMany({
      where: { householdId, isActive: true },
      orderBy: RULE_ORDER,
      select: { id: true, name: true, matchType: true, pattern: true, categoryId: true },
    });
    const covering = firstMatchingRule(rules, transaction.description);
    if (covering && covering.categoryId === categoryId) {
      return { proposal: null, alreadyCoveredBy: { id: covering.id, name: covering.name } };
    }

    const rule = { matchType: 'STARTS_WITH', pattern };
    // Análise para uma sugestão, não uma listagem: conta só os movimentos mais
    // recentes. `truncated` diz que o número é um mínimo (nada é alterado aqui).
    const recent = await this.prisma.transaction.findMany({
      where: { householdId, kind: transaction.kind, status: COUNTED_STATUS, id: { not: transactionId } },
      orderBy: { date: 'desc' },
      take: SIMILAR_ANALYSIS_LIMIT + 1,
      select: { description: true },
    });
    const scanned = recent.slice(0, SIMILAR_ANALYSIS_LIMIT);
    const similarCount = scanned.filter((t) => matchesRule(rule, t.description)).length;
    return {
      proposal: {
        matchType: 'STARTS_WITH',
        pattern,
        categoryId,
        similarCount,
        truncated: recent.length > SIMILAR_ANALYSIS_LIMIT,
        conflictsWith: covering ? { id: covering.id, name: covering.name } : null,
      },
    };
  }
}
