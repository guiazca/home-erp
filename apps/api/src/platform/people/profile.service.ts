import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { likeLiteral } from '../../shared/like';
import { canWrite } from '../auth/access-roles';
import { supportedLocales } from '../../shared/error-catalog';
import { PrismaService } from '../prisma/prisma.service';
import { isTimeZone } from '../../shared/today';
import { AVATAR_MAX_BYTES, detectAvatarType, type AvatarType } from './avatar';
import { START_PAGES, startPagesFor } from './start-pages';
import { normalizeHiddenModules } from './hidden-modules';
import { auditChanges, auditStamp } from '../audit/audit-event';

export { START_PAGES };
/** A preference for number and date formatting may only name a language the installation has (ADR-0048). */
export const LANGUAGES = supportedLocales();

export interface PreferencesInput {
  country?: string | null;
  language?: string | null;
  currency?: string | null;
  timezone?: string | null;
  startPage?: string | null;
  hiddenModules?: string[];
  theme?: string | null;
}

export interface Preferences {
  country: string | null;
  language: string | null;
  currency: string | null;
  timezone: string | null;
  startPage: string | null;
  hiddenModules: string[];
  theme: string | null;
}

const EMPTY: Preferences = {
  country: null,
  language: null,
  currency: null,
  timezone: null,
  startPage: null,
  hiddenModules: [],
  theme: null,
};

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
      hiddenModules: row.hiddenModules,
      theme: row.theme,
    };
  }

  /** The role the user holds in this household, or `null` when they are not a member. */
  private async roleOf(userId: string, householdId: string): Promise<string | null> {
    const membership = await this.prisma.householdMembership.findFirst({
      where: { userId, householdId },
      select: { role: true },
    });
    return membership?.role ?? null;
  }

  async get(userId: string, householdId: string) {
    const [user, membership, preferences, avatar] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { id: true, email: true, displayName: true },
      }),
      this.prisma.householdMembership.findFirst({
        where: { userId, householdId },
        select: { role: true, person: { select: { id: true, displayName: true } } },
      }),
      this.preferences(userId),
      this.prisma.userAvatar.findUnique({ where: { userId }, select: { userId: true } }),
    ]);
    const role = membership?.role ?? null;
    return {
      user,
      person: membership?.person ?? null,
      role,
      preferences,
      hasAvatar: avatar !== null,
      /** Pages this user may pick as their first screen; the server enforces the same list. */
      startPages: startPagesFor(role).map((p) => p.path),
    };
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
  async update(userId: string, householdId: string, input: { displayName?: string; preferences?: PreferencesInput }) {
    const displayName = input.displayName?.trim();
    if (input.displayName !== undefined && !displayName) {
      throw new BadRequestException({ messageCode: 'PERSON_NAME_EMPTY' });
    }
    // A read-only user manages their own preferences and password, but the name
    // is part of the household's records.
    if (displayName && !(await this.mayRename(userId, householdId, displayName))) {
      throw new ForbiddenException({ messageCode: 'PERSON_NAME_READ_ONLY' });
    }
    const p = input.preferences ?? {};
    if (p.timezone && !isTimeZone(p.timezone)) {
      throw new BadRequestException({ messageCode: 'PERSON_TIMEZONE_UNKNOWN' });
    }
    // A first screen is only a preference: the role decides which screens may be chosen.
    if (p.startPage) {
      const allowed = startPagesFor(await this.roleOf(userId, householdId)).some((s) => s.path === p.startPage);
      if (!allowed) throw new BadRequestException({ messageCode: 'PROFILE_START_PAGE_NOT_AVAILABLE' });
    }
    const data = {
      country: p.country === undefined ? undefined : p.country?.toUpperCase() || null,
      language: p.language,
      currency: p.currency === undefined ? undefined : p.currency?.toUpperCase() || null,
      timezone: p.timezone,
      startPage: p.startPage,
      hiddenModules: p.hiddenModules === undefined ? undefined : normalizeHiddenModules(p.hiddenModules),
      theme: p.theme,
    };

    await this.prisma.$transaction(async (tx) => {
      // Only a real change renames: the profile form sends the current name too, and
      // the household may call this person something else.
      const previousName = displayName
        ? (await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { displayName: true } })).displayName
        : undefined;
      if (displayName && displayName !== previousName) {
        // The same rule as a new person: no other active person of the household has this name (L3-01).
        const taken = await tx.person.findFirst({
          where: {
            householdId,
            isActive: true,
            displayName: { equals: likeLiteral(displayName), mode: 'insensitive' },
            OR: [{ membership: { is: null } }, { membership: { is: { userId: { not: userId } } } }],
          },
          select: { id: true },
        });
        if (taken) throw new ConflictException({ messageCode: 'PERSON_NAME_TAKEN' });
        await tx.user.update({ where: { id: userId }, data: { displayName } });
        // The family sees the same name wherever this person appears.
        await tx.person.updateMany({
          where: { householdId, membership: { userId, householdId } },
          data: { displayName },
        });
      }
      const previousPreferences = await tx.userPreference.findUnique({ where: { userId } });
      if (Object.values(data).some((v) => v !== undefined)) {
        await tx.userPreference.upsert({ where: { userId }, create: { userId, ...data }, update: data });
      }
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: 'HUMAN',
          actorId: userId,
          action: 'profile.updated',
          entityType: 'User',
          entityId: userId,
          changedFields: [
            ...(displayName && displayName !== previousName ? ['displayName'] : []),
            ...Object.entries(data)
              .filter(([, v]) => v !== undefined)
              .map(([k]) => k),
          ],
          changes: {
            ...auditChanges({ displayName: previousName }, { displayName: previousName === undefined ? undefined : displayName }, [
              'displayName',
            ]),
            ...auditChanges(previousPreferences, data, Object.keys(data)),
          },
        },
      });
    });
    return this.get(userId, householdId);
  }

  /** Stores the caller's own avatar after checking its content. Replaces any previous one. */
  async setAvatar(userId: string, householdId: string, bytes: Buffer): Promise<{ hasAvatar: true }> {
    if (bytes.length === 0 || bytes.length > AVATAR_MAX_BYTES) {
      throw new BadRequestException({ messageCode: 'PROFILE_AVATAR_TOO_LARGE' });
    }
    const mimeType: AvatarType | null = detectAvatarType(bytes);
    if (!mimeType) throw new BadRequestException({ messageCode: 'PROFILE_AVATAR_TYPE_NOT_ALLOWED' });
    await this.prisma.$transaction(async (tx) => {
      await tx.userAvatar.upsert({
        where: { userId },
        create: { userId, mimeType, bytes: new Uint8Array(bytes) },
        update: { mimeType, bytes: new Uint8Array(bytes) },
      });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: 'HUMAN',
          actorId: userId,
          action: 'profile.avatar_updated',
          entityType: 'User',
          entityId: userId,
          changedFields: ['avatar'],
        },
      });
    });
    return { hasAvatar: true };
  }

  async clearAvatar(userId: string, householdId: string): Promise<{ hasAvatar: false }> {
    await this.prisma.$transaction(async (tx) => {
      await tx.userAvatar.deleteMany({ where: { userId } });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: 'HUMAN',
          actorId: userId,
          action: 'profile.avatar_removed',
          entityType: 'User',
          entityId: userId,
          changedFields: ['avatar'],
        },
      });
    });
    return { hasAvatar: false };
  }

  /** The caller's own avatar only: the user id comes from the session, never from the URL. */
  async avatar(userId: string): Promise<{ mimeType: string; bytes: Buffer }> {
    const row = await this.prisma.userAvatar.findUnique({ where: { userId } });
    if (!row) throw new NotFoundException({ messageCode: 'PROFILE_AVATAR_NOT_FOUND' });
    return { mimeType: row.mimeType, bytes: Buffer.from(row.bytes) };
  }
}
