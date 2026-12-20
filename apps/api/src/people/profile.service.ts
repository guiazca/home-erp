import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { canWrite } from '../auth/access-roles';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';
import { isTimeZone } from '../shared/today';

/** Pages a user may choose to land on. A preference never grants access to anything. */
export const START_PAGES = [
  '/', '/atencao', '/calendario', '/transacoes', '/contas', '/beneficios', '/orcamento', '/relatorio', '/contratos',
] as const;
export const LANGUAGES = ['pt-PT', 'pt-BR', 'en-GB'] as const;

export interface PreferencesInput {
  country?: string | null;
  language?: string | null;
  currency?: string | null;
  timezone?: string | null;
  startPage?: string | null;
}

export interface Preferences {
  country: string | null;
  language: string | null;
  currency: string | null;
  timezone: string | null;
  startPage: string | null;
}

const EMPTY: Preferences = { country: null, language: null, currency: null, timezone: null, startPage: null };

/** The authenticated user's own profile. Nothing here takes a user id from the client. */
@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async preferences(userId: string): Promise<Preferences> {
    const row = await this.prisma.userPreference.findUnique({ where: { userId } });
    if (!row) return { ...EMPTY };
    return {
      country: row.country,
      language: row.language,
      currency: row.currency,
      timezone: row.timezone,
      startPage: row.startPage,
    };
  }

  async get(userId: string, householdId: string) {
    const [user, membership, preferences] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { id: true, email: true, displayName: true },
      }),
      this.prisma.householdMembership.findFirst({
        where: { userId, householdId },
        select: { role: true, person: { select: { id: true, displayName: true } } },
      }),
      this.preferences(userId),
    ]);
    return { user, person: membership?.person ?? null, role: membership?.role ?? null, preferences };
  }

  /** Sending the current name unchanged is not a rename. */
  private async mayRename(userId: string, householdId: string, displayName: string): Promise<boolean> {
    const membership = await this.prisma.householdMembership.findFirst({
      where: { userId, householdId },
      select: { role: true, user: { select: { displayName: true } } },
    });
    return !membership || canWrite(membership.role) || membership.user.displayName === displayName;
  }

  /** `undefined` keeps a value; `null` clears it, falling back to the household's. */
  async update(
    userId: string,
    householdId: string,
    input: { displayName?: string; preferences?: PreferencesInput },
  ) {
    const displayName = input.displayName?.trim();
    if (input.displayName !== undefined && !displayName) {
      throw new BadRequestException({ message: 'O nome não pode estar vazio.', messageCode: 'PERSON_NAME_EMPTY' });
    }
    // A read-only user manages their own preferences and password, but the name
    // is part of the household's records.
    if (displayName && !(await this.mayRename(userId, householdId, displayName))) {
      throw new ForbiddenException({ message: 'O seu acesso é só de leitura: o nome é alterado por quem gere a casa.', messageCode: 'PERSON_NAME_READ_ONLY' });
    }
    const p = input.preferences ?? {};
    if (p.timezone && !isTimeZone(p.timezone)) {
      throw new BadRequestException({ message: 'Fuso horário desconhecido (use, por exemplo, Europe/Lisbon).', messageCode: 'PERSON_TIMEZONE_UNKNOWN' });
    }
    const data = {
      country: p.country === undefined ? undefined : p.country?.toUpperCase() || null,
      language: p.language,
      currency: p.currency === undefined ? undefined : p.currency?.toUpperCase() || null,
      timezone: p.timezone,
      startPage: p.startPage,
    };

    await this.prisma.$transaction(async (tx) => {
      // Only a real change renames: the profile form sends the current name too, and
      // the household may call this person something else.
      const previousName = displayName
        ? (await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { displayName: true } })).displayName
        : undefined;
      if (displayName && displayName !== previousName) {
        await tx.user.update({ where: { id: userId }, data: { displayName } });
        // The family sees the same name wherever this person appears.
        await tx.person.updateMany({
          where: { householdId, membership: { userId, householdId } },
          data: { displayName },
        });
      }
      if (Object.values(data).some((v) => v !== undefined)) {
        await tx.userPreference.upsert({ where: { userId }, create: { userId, ...data }, update: data });
      }
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          actorId: userId,
          action: 'profile.updated',
          entityType: 'User',
          entityId: userId,
          changedFields: [
            ...(displayName ? ['displayName'] : []),
            ...Object.entries(data).filter(([, v]) => v !== undefined).map(([k]) => k),
          ],
        },
      });
    });
    return this.get(userId, householdId);
  }
}
