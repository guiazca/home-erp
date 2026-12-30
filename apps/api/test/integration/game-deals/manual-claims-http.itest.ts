/** Marking a free game as claimed, over HTTP against a real PostgreSQL. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ManualClaims } from '../../../src/modules/game-deals/claims/manual-claims';
import { openRegistration, signUp, startApp, type Session, type TestApp } from '../http/app';

const KEY = 'epic:synthetic-manual-claim';
const PATH = `/api/v1/game-deals/free-offers/${encodeURIComponent(KEY)}/claimed`;

let t: TestApp;
let a: Session;
let b: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  // The application is not installed by default (ADR-0060).
  await t.prisma.appInstallation.upsert({
    where: { key: 'game-deals' },
    update: { active: true },
    create: { key: 'game-deals', active: true },
  });
  a = await signUp(t, 'Jogos A');
  b = await signUp(t, 'Jogos B');
  await t.prisma.freeOfferCatalogEntry.create({
    data: {
      key: KEY,
      supplier: 'epic',
      supplierId: 'synthetic-manual-claim',
      title: 'Synthetic',
      url: 'https://store.example.test/p/synthetic',
      kind: 'PERMANENT',
      lastSeenAt: new Date(),
    },
  });
});

afterAll(async () => {
  await t?.prisma.freeOfferCatalogEntry.deleteMany({ where: { key: KEY } });
  await t?.prisma.appInstallation.deleteMany({ where: { key: 'game-deals' } });
  await t?.close();
});

async function eligibilityFor(s: Session): Promise<unknown> {
  const res = await t.http().get('/api/v1/game-deals/free-offers').set('Cookie', s.cookie).expect(200);
  return (res.body.offers as Array<{ key: string; eligibility: unknown }>).find((o) => o.key === KEY)?.eligibility;
}

const rows = () => t.prisma.claimAttempt.findMany({ where: { offerKey: KEY } });

describe('manual claims (HTTP)', () => {
  it('needs a session', async () => {
    await t.http().put(PATH).expect(401);
    await t.http().delete(PATH).expect(401);
  });

  it('refuses an offer that is not in the catalogue', async () => {
    await t.http().put('/api/v1/game-deals/free-offers/epic%3Aunknown/claimed').set('Cookie', a.cookie).expect(404);
  });

  it('keeps one record when the request is repeated at the same time', async () => {
    await Promise.all(Array.from({ length: 6 }, () => t.http().put(PATH).set('Cookie', a.cookie).expect(204)));

    expect(await rows()).toMatchObject([{ householdId: a.householdId, status: 'CLAIMED' }]);
    expect(await eligibilityFor(a)).toEqual({ status: 'blocked', reason: 'already-owned' });
  });

  it('is not seen nor undone by another household', async () => {
    expect(await eligibilityFor(b)).toEqual({ status: 'eligible' });
    await t.http().delete(PATH).set('Cookie', b.cookie).expect(204);
    expect(await eligibilityFor(a)).toEqual({ status: 'blocked', reason: 'already-owned' });
  });

  it('is not shared with another person of the same household', async () => {
    const claims = new ManualClaims(t.prisma);
    expect(await claims.claimedKeys(a, [KEY])).toEqual(new Set([KEY]));
    expect(await claims.claimedKeys({ householdId: a.householdId, userId: b.userId }, [KEY])).toEqual(new Set());
  });

  it('is undone by who marked it', async () => {
    await t.http().delete(PATH).set('Cookie', a.cookie).expect(204);

    expect(await rows()).toEqual([]);
    expect(await eligibilityFor(a)).toEqual({ status: 'eligible' });
  });
});
