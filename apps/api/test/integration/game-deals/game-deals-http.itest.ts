/**
 * Free games over HTTP against a real PostgreSQL: who may read the list, what it says about each
 * offer, and what it tells the person when the store could not be read. The store is never contacted.
 * Synthetic data only.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from '../http/app';
import { createPrismaFreeOfferStore } from '../../../src/modules/game-deals/suppliers/free-offer-catalog.prisma-store';
import { createPrismaSupplierCheckStore } from '../../../src/modules/game-deals/suppliers/supplier-check.prisma-store';
import type { FreeOffer } from '../../../src/modules/game-deals/domain/free-offer';

const ROUTE = '/api/v1/game-deals/free-offers';
const HOUR = 3_600_000;
let t: TestApp;
let session: Session;

const setActive = (active: boolean) =>
  t.prisma.appInstallation.upsert({ where: { key: 'game-deals' }, update: { active }, create: { key: 'game-deals', active } });
const clear = async () => {
  await t.prisma.freeOfferCatalogEntry.deleteMany({});
  await t.prisma.supplierCheck.deleteMany({});
};

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  session = await signUp(t, 'Jogos');
});

beforeEach(async () => {
  await clear();
  await setActive(true);
});

afterAll(async () => {
  if (!t) return;
  await clear();
  // Other files expect the application not to be installed, as after the migrations.
  await t.prisma.appInstallation.deleteMany({ where: { key: 'game-deals' } });
  await t.close();
});

function offer(id: string, over: Partial<FreeOffer> = {}): FreeOffer {
  return {
    key: `epic:${id}`,
    supplier: 'epic',
    supplierId: id,
    title: `Jogo ${id}`,
    url: `https://store.example.test/${id}`,
    kind: 'permanent',
    currency: 'EUR',
    startsAt: null,
    endsAt: new Date(Date.now() + 24 * HOUR),
    ...over,
  };
}
const save = (offers: FreeOffer[]) =>
  createPrismaFreeOfferStore(t.prisma as unknown as Parameters<typeof createPrismaFreeOfferStore>[0]).replaceActiveOffers(
    'epic',
    offers,
    new Date(),
  );
const read = () => t.http().get(ROUTE).set('Cookie', session.cookie);

describe('free offers route', () => {
  it('needs a session, and needs the application to be switched on', async () => {
    await t.http().get(ROUTE).expect(401);
    await setActive(false);
    const refused = await read().expect(403);
    expect(refused.body).toMatchObject({ messageCode: 'APP_NOT_ACTIVE' });
  });

  it('says nothing was read yet, before the first read', async () => {
    const res = await read().expect(200);
    expect(res.body).toEqual({
      offers: [],
      lastReadAt: null,
      readFailed: false,
      noOffers: false,
      stores: [
        { supplier: 'epic', lastReadAt: null, readFailed: false, noOffers: false },
        { supplier: 'steam', lastReadAt: null, readFailed: false, noOffers: false },
      ],
    });
  });

  it('reports each store on its own: a failing Steam read does not mark Epic as failed', async () => {
    const good = new Date('2026-12-30T10:00:00.000Z');
    await createPrismaSupplierCheckStore(t.prisma).record('epic', good, null);
    await createPrismaSupplierCheckStore(t.prisma).record('steam', new Date('2026-12-30T11:00:00.000Z'), 'network');

    const res = await read().expect(200);
    expect(res.body.readFailed).toBe(false);
    expect(res.body.stores).toEqual([
      { supplier: 'epic', lastReadAt: good.toISOString(), readFailed: false, noOffers: false },
      { supplier: 'steam', lastReadAt: null, readFailed: true, noOffers: false },
    ]);
  });

  it('marks what can be claimed and why the rest cannot', async () => {
    await save([offer('vale'), offer('acabou', { endsAt: new Date(Date.now() - HOUR) }), offer('fora', { currency: 'USD' })]);

    const res = await read().expect(200);

    const eligibility = Object.fromEntries(
      res.body.offers.map((o: { supplierId: string; eligibility: unknown }) => [o.supplierId, o.eligibility]),
    );
    expect(eligibility).toEqual({
      vale: { status: 'eligible' },
      acabou: { status: 'blocked', reason: 'expired' },
      fora: { status: 'blocked', reason: 'unsupported-currency' },
    });
  });

  it('keeps the last good list and says the newest read failed', async () => {
    const checks = createPrismaSupplierCheckStore(t.prisma);
    const good = new Date('2026-12-30T06:00:00.000Z');
    await save([offer('guardado')]);
    await checks.record('epic', good, null);
    await checks.record('epic', new Date('2026-12-30T12:00:00.000Z'), 'internal');

    const res = await read().expect(200);

    expect(res.body).toMatchObject({ lastReadAt: good.toISOString(), readFailed: true, noOffers: false });
    expect(res.body.offers).toHaveLength(1);
  });

  it('a store with no free game is not a failed read', async () => {
    await createPrismaSupplierCheckStore(t.prisma).record('epic', new Date(), 'no-offers');
    const res = await read().expect(200);
    expect(res.body).toMatchObject({ readFailed: false, noOffers: true });
  });
});
