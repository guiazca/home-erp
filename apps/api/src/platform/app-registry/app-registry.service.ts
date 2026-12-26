import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { auditChanges, auditStamp } from '../audit/audit-event';
import { InstanceService } from '../instance/instance.service';
import { PrismaService } from '../prisma/prisma.service';
import { deactivateProblem, installProblem, statusOf, type AppProblem, type AppStatus } from './app-lifecycle';
import { APP_MANIFESTS, manifestProblems, type AppManifest } from './app-manifest';

export interface AppView {
  key: string;
  status: AppStatus;
  dependsOn: readonly string[];
}

export interface AppRegistryView {
  apps: AppView[];
  /** Whether the caller may install and switch applications off. Decided here, never by the client. */
  canManage: boolean;
}

type Actor = { userId: string; householdId: string };

/**
 * Which applications of this release are installed on the instance (ADR-0060). Installing is a
 * data operation: all the code ships with every release, and this only decides whether the
 * routes of an application answer. Only the instance administrator changes it.
 */
@Injectable()
export class AppRegistryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly instance: InstanceService,
    @Inject(APP_MANIFESTS) private readonly manifests: readonly AppManifest[],
  ) {
    // A release with contradictory manifests must not start: every later decision trusts them.
    const problems = manifestProblems(manifests);
    if (problems.length > 0) throw new Error(`invalid application manifests: ${problems.join('; ')}`);
  }

  keys(): string[] {
    return this.manifests.map((m) => m.key);
  }

  /** Read on every request to an application route, so a change applies to the next request. */
  async isActive(key: string): Promise<boolean> {
    const row = await this.prisma.appInstallation.findUnique({ where: { key }, select: { active: true } });
    return statusOf(row) === 'active';
  }

  async list(userId: string): Promise<AppRegistryView> {
    const [statuses, canManage] = await Promise.all([this.statuses(this.prisma), this.instance.isAdmin(userId)]);
    return { apps: this.view(statuses), canManage };
  }

  /** Installs an application, or switches a disabled one back on. Already active: nothing to do. */
  async install(actor: Actor, key: string): Promise<AppRegistryView> {
    return this.change(actor, key, true);
  }

  /** Switches an application off. Its data stays, and switching it back on restores it. */
  async deactivate(actor: Actor, key: string): Promise<AppRegistryView> {
    return this.change(actor, key, false);
  }

  private async change(actor: Actor, key: string, active: boolean): Promise<AppRegistryView> {
    // First, and whatever the key: someone who may not manage applications learns nothing about them.
    if (!(await this.instance.isAdmin(actor.userId))) throw new ForbiddenException({ messageCode: 'APP_ADMIN_ONLY' });

    const statuses = await this.prisma.$transaction(async (tx) => {
      const before = await this.statuses(tx);
      const problem = active ? installProblem(key, this.manifests, before) : deactivateProblem(key, this.manifests, before);
      if (problem) throw refusal(problem);

      const previous = before.get(key) ?? 'available';
      const next: AppStatus = active ? 'active' : 'disabled';
      if (previous === next) return before;

      await tx.appInstallation.upsert({ where: { key }, update: { active }, create: { key, active } });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId: actor.householdId,
          actorType: 'HUMAN',
          actorId: actor.userId,
          action: actionName(previous, next),
          entityType: 'Instance',
          entityId: actor.householdId,
          changedFields: [key],
          changes: auditChanges({ [key]: previous }, { [key]: next }, [key]),
        },
      });
      return new Map(before).set(key, next);
    });
    return { apps: this.view(statuses), canManage: true };
  }

  private async statuses(client: Pick<PrismaService, 'appInstallation'>): Promise<Map<string, AppStatus>> {
    const rows = await client.appInstallation.findMany({ select: { key: true, active: true } });
    return new Map(rows.map((row) => [row.key, statusOf(row)]));
  }

  /** Manifest order. A row for an application that left the release is not shown. */
  private view(statuses: ReadonlyMap<string, AppStatus>): AppView[] {
    return this.manifests.map((m) => ({ key: m.key, status: statuses.get(m.key) ?? 'available', dependsOn: m.dependsOn }));
  }
}

function actionName(previous: AppStatus, next: AppStatus): string {
  if (next === 'disabled') return 'app.deactivated';
  return previous === 'available' ? 'app.installed' : 'app.activated';
}

function refusal(problem: AppProblem): Error {
  if (problem === 'APP_UNKNOWN') return new NotFoundException({ messageCode: problem });
  return new ConflictException({ messageCode: problem });
}
