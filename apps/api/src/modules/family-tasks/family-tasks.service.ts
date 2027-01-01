import { Injectable } from '@nestjs/common';
import type { FamilyTask, FamilyTaskStatus, Prisma } from '@prisma/client';
import { auditStamp } from '../../platform/audit/audit-event';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { newId } from '../../shared/id';
import { normalizeTaskTitle } from './task-title';

const RECENT_DONE_MS = 7 * 24 * 60 * 60 * 1000;
/** Most done tasks returned at once. The answer says when there are more. */
export const DONE_LIMIT = 200;

/** Who is asking. `ai` is true when the request came with an API credential. */
export interface TaskActor {
  householdId: string;
  userId: string;
  ai: boolean;
}

export interface TaskView {
  id: string;
  title: string;
  status: FamilyTaskStatus;
  createdAt: string;
  createdBy: string | null;
  createdByAi: boolean;
  doneAt: string | null;
  doneBy: string | null;
}

export interface TaskList {
  /** Every planned task, oldest first. */
  planned: TaskView[];
  /** Done tasks, newest first. */
  done: TaskView[];
  /** There are done tasks that this answer leaves out. */
  olderDone: boolean;
}

const isDuplicate = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === 'P2002';

/** The household's shared list (ADR-0065). Every query filters by the household of the session. */
@Injectable()
export class FamilyTasksService {
  constructor(private readonly prisma: PrismaService) {}

  /** Planned tasks, and those done in the last 7 days; with `allDone`, the older ones too. */
  async list(householdId: string, allDone: boolean, now = new Date()): Promise<TaskList> {
    const since = new Date(now.getTime() - RECENT_DONE_MS);
    const [planned, done, doneTotal] = await Promise.all([
      this.prisma.familyTask.findMany({ where: { householdId, status: 'PLANNED' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
      this.prisma.familyTask.findMany({
        where: { householdId, status: 'DONE', ...(allDone ? {} : { doneAt: { gte: since } }) },
        orderBy: [{ doneAt: 'desc' }, { id: 'desc' }],
        take: DONE_LIMIT,
      }),
      this.prisma.familyTask.count({ where: { householdId, status: 'DONE' } }),
    ]);
    const views = await this.toViews(householdId, [...planned, ...done]);
    return { planned: views.slice(0, planned.length), done: views.slice(planned.length), olderDone: doneTotal > done.length };
  }

  /** A task already planned with the same text is returned as it is, also when two requests race. */
  async create(actor: TaskActor, input: unknown): Promise<{ status: 'created' | 'existing'; task: TaskView } | null> {
    const text = normalizeTaskTitle(input);
    if (!text) return null;
    const { householdId } = actor;
    const findPlanned = () => this.prisma.familyTask.findFirst({ where: { householdId, titleKey: text.titleKey, status: 'PLANNED' } });

    for (let attempt = 1; ; attempt++) {
      const existing = await findPlanned();
      if (existing) return { status: 'existing', task: await this.toView(existing) };
      try {
        const task = await this.prisma.$transaction(async (tx) => {
          const row = await tx.familyTask.create({
            data: { id: newId(), householdId, ...text, createdById: actor.userId, createdByAi: actor.ai },
          });
          await this.audit(tx, actor, 'family_task.created', row.id, ['title']);
          return row;
        });
        return { status: 'created', task: await this.toView(task) };
      } catch (error) {
        // Another request planned it first: read it on the next turn.
        if (!isDuplicate(error) || attempt === 3) throw error;
      }
    }
  }

  /** Setting the state a task already has changes nothing, so a repeated request is harmless. */
  async setStatus(actor: TaskActor, id: string, status: FamilyTaskStatus): Promise<TaskView | 'duplicate' | null> {
    const done = status === 'DONE';
    return this.change(actor, id, { status: { not: status } }, 'family_task.status_changed', ['status'], {
      status,
      doneAt: done ? new Date() : null,
      doneById: done ? actor.userId : null,
    });
  }

  async rename(actor: TaskActor, id: string, input: unknown): Promise<TaskView | 'invalid' | 'duplicate' | null> {
    const text = normalizeTaskTitle(input);
    if (!text) return 'invalid';
    return this.change(actor, id, { title: { not: text.title } }, 'family_task.renamed', ['title'], text);
  }

  async remove(actor: TaskActor, id: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.familyTask.deleteMany({ where: { id, householdId: actor.householdId } });
      if (count > 0) await this.audit(tx, actor, 'family_task.deleted', id, []);
      return count > 0;
    });
  }

  private async change(
    actor: TaskActor,
    id: string,
    unless: Prisma.FamilyTaskWhereInput,
    action: string,
    fields: string[],
    data: Prisma.FamilyTaskUpdateManyMutationInput & { doneById?: string | null },
  ): Promise<TaskView | 'duplicate' | null> {
    const own = { id, householdId: actor.householdId };
    try {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.familyTask.updateMany({ where: { ...own, ...unless }, data });
        if (count > 0) await this.audit(tx, actor, action, id, fields);
      });
    } catch (error) {
      if (isDuplicate(error)) return 'duplicate';
      throw error;
    }
    const row = await this.prisma.familyTask.findFirst({ where: own });
    return row && this.toView(row);
  }

  /** Names of what changed, never the text of the task (ADR-0038, point 6). */
  private async audit(tx: Prisma.TransactionClient, actor: TaskActor, action: string, entityId: string, changedFields: string[]) {
    await tx.auditEvent.create({
      data: {
        ...auditStamp(),
        householdId: actor.householdId,
        actorType: actor.ai ? 'AI' : 'HUMAN',
        actorId: actor.userId,
        action,
        entityType: 'FamilyTask',
        entityId,
        changedFields,
      },
    });
  }

  private async toView(row: FamilyTask): Promise<TaskView> {
    return (await this.toViews(row.householdId, [row]))[0]!;
  }

  private async toViews(householdId: string, rows: FamilyTask[]): Promise<TaskView[]> {
    const userIds = [...new Set(rows.flatMap((r) => [r.createdById, r.doneById ?? r.createdById]))];
    const members = userIds.length
      ? await this.prisma.householdMembership.findMany({
          where: { householdId, userId: { in: userIds } },
          select: { userId: true, user: { select: { displayName: true } } },
        })
      : [];
    const names = new Map(members.map((m) => [m.userId, m.user.displayName]));
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      createdBy: names.get(r.createdById) ?? null,
      createdByAi: r.createdByAi,
      doneAt: r.doneAt?.toISOString() ?? null,
      doneBy: (r.doneById && names.get(r.doneById)) ?? null,
    }));
  }
}
