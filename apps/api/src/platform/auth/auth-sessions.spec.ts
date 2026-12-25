import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { AuthService } from './auth.service';
import type { PrismaService } from '../prisma/prisma.service';

vi.stubEnv('SESSION_SECRET', 'x'.repeat(40));
vi.stubEnv('DATABASE_URL', 'postgresql://u:p@h:5432/d');

/**
 * D-10: a person lists and ends only their own browser sessions. Another person's
 * session, or a read-only API credential, is "not found" from their side.
 */
interface SessionRow {
  id: string;
  userId: string;
  apiReadOnly: boolean;
  revokedAt: Date | null;
  userAgent: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
}

const SESSIONS: SessionRow[] = [
  {
    id: '00000000-0000-4000-8000-00000000000a',
    userId: 'user-1',
    apiReadOnly: false,
    revokedAt: null,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/124.0 Safari/537.36',
    createdAt: new Date('2026-12-01T10:00:00Z'),
    lastSeenAt: new Date('2026-12-24T09:00:00Z'),
    expiresAt: new Date('2027-01-01T00:00:00Z'),
  },
  {
    id: '00000000-0000-4000-8000-00000000000b',
    userId: 'user-1',
    apiReadOnly: false,
    revokedAt: null,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4) Version/17.4 Safari/604.1',
    createdAt: new Date('2026-12-10T10:00:00Z'),
    lastSeenAt: new Date('2026-12-24T08:00:00Z'),
    expiresAt: new Date('2027-01-01T00:00:00Z'),
  },
  {
    id: '00000000-0000-4000-8000-00000000000c',
    userId: 'user-2',
    apiReadOnly: false,
    revokedAt: null,
    userAgent: 'Mozilla/5.0 (Windows NT 10.0) Firefox/126.0',
    createdAt: new Date('2026-12-02T10:00:00Z'),
    lastSeenAt: new Date('2026-12-24T07:00:00Z'),
    expiresAt: new Date('2027-01-01T00:00:00Z'),
  },
  {
    id: '00000000-0000-4000-8000-00000000000d',
    userId: 'user-1',
    apiReadOnly: true,
    revokedAt: null,
    userAgent: null,
    createdAt: new Date('2026-12-03T10:00:00Z'),
    lastSeenAt: new Date('2026-12-24T07:00:00Z'),
    expiresAt: new Date('2027-01-01T00:00:00Z'),
  },
];

/** A fake Prisma that applies the `where` of the calls it receives, the way the database would. */
function fakeService() {
  const matches = (row: SessionRow, where: Record<string, unknown>): boolean => {
    const fields = row as unknown as Record<string, unknown>;
    return Object.entries(where).every(([key, value]) => {
      if (value && typeof value === 'object' && 'gt' in value) {
        const field = fields[key];
        return field instanceof Date && field > (value as { gt: Date }).gt;
      }
      return fields[key] === value;
    });
  };
  const findMany = vi.fn(async ({ where }: { where: Record<string, unknown> }) => SESSIONS.filter((s) => matches(s, where)));
  const findFirst = vi.fn(async ({ where }: { where: Record<string, unknown> }) => SESSIONS.find((s) => matches(s, where)) ?? null);
  const updateMany = vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: { revokedAt: Date } }) => {
    let count = 0;
    for (const s of SESSIONS) {
      if (matches(s, where)) {
        s.revokedAt = data.revokedAt;
        count += 1;
      }
    }
    return { count };
  });
  const prisma = { session: { findMany, findFirst, updateMany } } as unknown as PrismaService;
  return { service: new AuthService(prisma, {} as never, {} as never, {} as never), findMany, updateMany, prisma };
}

const NOW = new Date('2026-12-25T12:00:00Z');

beforeEach(() => {
  for (const s of SESSIONS) s.revokedAt = null;
});

describe('listing browser sessions (D-10)', () => {
  it("shows only the person's own live browser sessions, one per device, without tokens or addresses", async () => {
    const { service } = fakeService();
    const listed = await service.listSessions('user-1', SESSIONS[0]!.id, NOW);

    expect(listed.map((s) => s.id)).toEqual([SESSIONS[0]!.id, SESSIONS[1]!.id]);
    expect(listed[0]).toEqual({
      id: SESSIONS[0]!.id,
      device: { browser: 'chrome', os: 'macos' },
      createdAt: '2026-12-01T10:00:00.000Z',
      lastSeenAt: '2026-12-24T09:00:00.000Z',
      current: true,
    });
    expect(listed[1]!.current).toBe(false);
    expect(JSON.stringify(listed)).not.toMatch(/userAgent|tokenHash|ipAddress|Mozilla/);
  });

  it('never lists another person, or a read-only API credential', async () => {
    const { service } = fakeService();
    const listed = await service.listSessions('user-2', SESSIONS[2]!.id, NOW);
    expect(listed.map((s) => s.id)).toEqual([SESSIONS[2]!.id]);
  });
});

describe('ending a session remotely (D-10)', () => {
  it('ends one of its own sessions and leaves the others open', async () => {
    const { service } = fakeService();
    await service.revokeSession('user-1', SESSIONS[1]!.id, SESSIONS[0]!.id, false);

    expect(SESSIONS[1]!.revokedAt).toBeInstanceOf(Date);
    expect(SESSIONS[0]!.revokedAt).toBeNull();
  });

  it("refuses another person's session as not found, and changes nothing", async () => {
    const { service } = fakeService();
    await expect(service.revokeSession('user-1', SESSIONS[2]!.id, SESSIONS[0]!.id, false)).rejects.toBeInstanceOf(NotFoundException);
    expect(SESSIONS[2]!.revokedAt).toBeNull();
  });

  it('refuses a read-only API credential, which is not a browser session', async () => {
    const { service } = fakeService();
    await expect(service.revokeSession('user-1', SESSIONS[3]!.id, SESSIONS[0]!.id, false)).rejects.toBeInstanceOf(NotFoundException);
    expect(SESSIONS[3]!.revokedAt).toBeNull();
  });

  it('will not end the current session without an explicit confirmation', async () => {
    const { service } = fakeService();
    await expect(service.revokeSession('user-1', SESSIONS[0]!.id, SESSIONS[0]!.id, false)).rejects.toBeInstanceOf(ConflictException);
    expect(SESSIONS[0]!.revokedAt).toBeNull();

    await service.revokeSession('user-1', SESSIONS[0]!.id, SESSIONS[0]!.id, true);
    expect(SESSIONS[0]!.revokedAt).toBeInstanceOf(Date);
  });
});
