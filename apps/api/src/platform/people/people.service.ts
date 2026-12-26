import type { Prisma } from '@prisma/client';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../../shared/id';
import { likeLiteral } from '../../shared/like';
import { auditChanges, auditStamp } from '../../shared/audit-event';

export interface PersonInput {
  displayName?: string;
  relationship?: string | null;
  isActive?: boolean;
}

/**
 * People of a household, with or without a login. The household visibility
 * policy is unchanged: every member sees every person. A person is never
 * deleted, and links are always by id, so renaming rewrites no history.
 */
@Injectable()
export class PeopleService {
  constructor(private readonly prisma: PrismaService) {}

  async list(householdId: string, currentUserId?: string) {
    const people = await this.prisma.person.findMany({
      where: { householdId },
      orderBy: [{ isActive: 'desc' }, { displayName: 'asc' }],
      include: {
        membership: { select: { userId: true, role: true, revokedAt: true } },
        _count: { select: { heldAccounts: true, heldContracts: true, responsibleContracts: true } },
      },
    });
    return people.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      relationship: p.relationship,
      isActive: p.isActive,
      hasLogin: p.membership !== null && p.membership.revokedAt === null,
      accessRevoked: p.membership !== null && p.membership.revokedAt !== null,
      isMe: currentUserId !== undefined && p.membership?.userId === currentUserId,
      role: p.membership && p.membership.revokedAt === null ? p.membership.role : null,
      heldAccounts: p._count.heldAccounts,
      contracts: p._count.heldContracts + p._count.responsibleContracts,
    }));
  }

  async create(householdId: string, input: PersonInput & { displayName: string }, actorId?: string) {
    const displayName = await this.assertNameFree(householdId, input.displayName);
    const id = newId();
    await this.prisma.$transaction(async (tx) => {
      await tx.person.create({
        data: { id, householdId, displayName, relationship: input.relationship?.trim() || null },
      });
      await this.audit(
        tx,
        householdId,
        'person.created',
        id,
        ['displayName', 'relationship'],
        auditChanges(null, { displayName, relationship: input.relationship?.trim() || null }, ['displayName', 'relationship']),
        actorId,
      );
    });
    return { id };
  }

  async update(householdId: string, id: string, input: PersonInput, actorId: string) {
    const person = await this.prisma.person.findFirst({
      where: { id, householdId },
      include: { membership: { select: { userId: true, revokedAt: true } } },
    });
    if (!person) throw new NotFoundException({ messageCode: 'PERSON_NOT_FOUND' });

    // A membership that was revoked is not access: such a person is managed like any other
    // (senior review L3-02).
    const hasAccess = person.membership !== null && person.membership.revokedAt === null;
    const ownedByOther = hasAccess && person.membership!.userId !== actorId;
    // The display name of someone with a login belongs to that user's profile.
    if (ownedByOther && input.displayName !== undefined && input.displayName.trim() !== person.displayName) {
      throw new BadRequestException({ messageCode: 'PERSON_NAME_CHANGE_ON_PROFILE' });
    }
    if (hasAccess && input.isActive === false) {
      throw new BadRequestException({ messageCode: 'PERSON_WITH_ACCESS_NOT_ARCHIVABLE' });
    }

    const data = {
      displayName:
        input.displayName === undefined || input.displayName.trim() === person.displayName
          ? undefined
          : await this.assertNameFree(householdId, input.displayName, id),
      relationship: input.relationship === undefined ? undefined : input.relationship?.trim() || null,
      isActive: input.isActive,
    };
    const toggled = input.isActive !== undefined && input.isActive !== person.isActive;
    await this.prisma.$transaction(async (tx) => {
      await tx.person.update({ where: { id }, data });
      await this.audit(
        tx,
        householdId,
        toggled ? (input.isActive ? 'person.reactivated' : 'person.archived') : 'person.updated',
        id,
        Object.entries(data)
          .filter(([, v]) => v !== undefined)
          .map(([k]) => k),
        auditChanges(person, data, ['displayName', 'relationship', 'isActive']),
        actorId,
      );
    });
    return { id };
  }

  private async assertNameFree(householdId: string, raw: string, exceptId?: string): Promise<string> {
    const name = raw.trim();
    if (!name) throw new BadRequestException({ messageCode: 'PERSON_NAME_EMPTY' });
    const taken = await this.prisma.person.findFirst({
      where: {
        householdId,
        isActive: true,
        displayName: { equals: likeLiteral(name), mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (taken) throw new ConflictException({ messageCode: 'PERSON_NAME_TAKEN' });
    return name;
  }

  private audit(
    tx: Pick<PrismaService, 'auditEvent'>,
    householdId: string,
    action: string,
    entityId: string,
    changedFields: string[],
    changes: Prisma.InputJsonObject,
    actorId?: string,
  ) {
    return tx.auditEvent.create({
      data: { ...auditStamp(), householdId, actorType: 'HUMAN', actorId, action, entityType: 'Person', entityId, changedFields, changes },
    });
  }
}
