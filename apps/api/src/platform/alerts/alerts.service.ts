import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../../shared/id';
import { planReconciliation, type StoredAlert } from './alert-plan';
import type { AlertDraft } from './alert-source';
import { PLATFORM_APP } from './platform-alert-source';

/** How many alerts the list returns at most. `more` tells when some were left out. */
export const ALERT_LIST_LIMIT = 200;

export interface AlertView {
  id: string;
  app: string;
  kind: string;
  params: Record<string, string>;
  link: string;
  openedAt: string;
  readAt: string | null;
}

/** Alerts of the applications that are switched on, for one person of one household. */
@Injectable()
export class AlertsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The apps that are active now, and the platform. An app without a row, or switched off, shows nothing. */
  private async activeApps(): Promise<string[]> {
    const rows = await this.prisma.appInstallation.findMany({ where: { active: true }, select: { key: true } });
    // The platform's own alerts are always listed; they do not belong to an application that can be switched off.
    return [PLATFORM_APP, ...rows.map((r) => r.key)];
  }

  private async scope(householdId: string, userId: string): Promise<Prisma.AlertWhereInput | null> {
    const apps = await this.activeApps();
    if (apps.length === 0) return null;
    return {
      householdId,
      closedAt: null,
      app: { in: apps },
      OR: [{ userId: null }, { userId }],
    };
  }

  /** Open alerts, unread first, then newest first. Never writes. */
  async list(householdId: string, userId: string): Promise<{ alerts: AlertView[]; more: boolean }> {
    const where = await this.scope(householdId, userId);
    if (!where) return { alerts: [], more: false };

    const order: Prisma.AlertOrderByWithRelationInput[] = [{ openedAt: 'desc' }, { id: 'desc' }];
    const unread = await this.prisma.alert.findMany({
      where: { ...where, reads: { none: { userId } } },
      orderBy: order,
      take: ALERT_LIST_LIMIT + 1,
      select: { id: true, app: true, kind: true, params: true, link: true, openedAt: true },
    });
    const unreadPage = unread.slice(0, ALERT_LIST_LIMIT);
    const room = ALERT_LIST_LIMIT - unreadPage.length;

    const read =
      room > 0
        ? await this.prisma.alert.findMany({
            where: { ...where, reads: { some: { userId } } },
            orderBy: order,
            take: room + 1,
            select: {
              id: true,
              app: true,
              kind: true,
              params: true,
              link: true,
              openedAt: true,
              reads: { where: { userId }, select: { readAt: true }, take: 1 },
            },
          })
        : [];
    const readPage = read.slice(0, room);

    const alerts: AlertView[] = [...unreadPage.map((a) => view(a, null)), ...readPage.map((a) => view(a, a.reads[0]?.readAt ?? null))];
    return { alerts, more: unread.length > ALERT_LIST_LIMIT || read.length > room };
  }

  /** Marks the ids as read for this person. Ids outside her scope are ignored, without telling. Repeating is harmless. */
  async markRead(householdId: string, userId: string, ids: string[], now: Date = new Date()): Promise<void> {
    const where = await this.scope(householdId, userId);
    if (!where) return;
    const visible = await this.prisma.alert.findMany({ where: { ...where, id: { in: ids } }, select: { id: true } });
    if (visible.length === 0) return;
    await this.prisma.alertRead.createMany({
      data: visible.map((a) => ({ alertId: a.id, userId, householdId, readAt: now })),
      skipDuplicates: true,
    });
  }

  /**
   * Brings one application's alerts of one household to what its source says is true now.
   * Under a lock on the household, so two runs cannot both create the same alert.
   */
  async reconcile(app: string, householdId: string, drafts: AlertDraft[], now: Date): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM core.households WHERE id = ${householdId}::uuid FOR UPDATE`;
      const rows = await tx.alert.findMany({
        where: { householdId, app },
        select: { id: true, key: true, kind: true, userId: true, params: true, link: true, closedAt: true },
      });
      const stored: StoredAlert[] = rows.map((r) => ({ ...r, params: r.params as Record<string, string> }));
      const plan = planReconciliation(stored, drafts, now);

      if (plan.clearReads.length > 0) await tx.alertRead.deleteMany({ where: { alertId: { in: plan.clearReads } } });
      if (plan.create.length > 0) {
        await tx.alert.createMany({
          data: plan.create.map((c) => ({
            id: newId(),
            householdId,
            userId: c.userId ?? null,
            app,
            kind: c.kind,
            key: c.key,
            params: c.params,
            link: c.link,
            openedAt: c.openedAt,
          })),
        });
      }
      for (const u of plan.update) {
        await tx.alert.update({
          where: { id: u.id },
          data: {
            kind: u.kind,
            userId: u.userId,
            params: u.params,
            link: u.link,
            ...(u.reopened ? { closedAt: null, openedAt: u.openedAt } : {}),
          },
        });
      }
      if (plan.close.length > 0) await tx.alert.updateMany({ where: { id: { in: plan.close } }, data: { closedAt: now } });
    });
  }

  /** Housekeeping: closed alerts older than the cutoff are forgotten, with their reads. */
  async purgeClosedBefore(cutoff: Date): Promise<number> {
    const { count } = await this.prisma.alert.deleteMany({ where: { closedAt: { lt: cutoff } } });
    return count;
  }
}

function view(
  a: { id: string; app: string; kind: string; params: Prisma.JsonValue; link: string; openedAt: Date },
  readAt: Date | null,
): AlertView {
  return {
    id: a.id,
    app: a.app,
    kind: a.kind,
    params: a.params as Record<string, string>,
    link: a.link,
    openedAt: a.openedAt.toISOString(),
    readAt: readAt ? readAt.toISOString() : null,
  };
}
