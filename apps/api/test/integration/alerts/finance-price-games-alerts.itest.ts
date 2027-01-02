/** Finance, price and game alerts through the central list, against a real PostgreSQL. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AlertCollector } from '../../../src/platform/alerts/alert-collector';
import { addDays, formatIso } from '../../../src/shared/dates';
import { todayIn } from '../../../src/shared/today';
import { newId } from '../../../src/shared/id';
import { openRegistration, signUp, startApp, type Session, type TestApp } from '../http/app';

const APPS = ['finance', 'price-tracking', 'game-deals'];
const GAME_KEY = 'epic:alerts-itest-1';

let t: TestApp;
let a: Session;
let b: Session;
let previous: Record<string, boolean | null> = {};
let householdA = '';
let householdB = '';
let cardId = '';

const list = async (s: Session) =>
  (await t.http().get('/api/v1/alerts').set('Cookie', s.cookie).expect(200)).body.alerts as Array<{
    kind: string;
    params: Record<string, string>;
    readAt: string | null;
    id: string;
  }>;
const titles = (alerts: Array<{ params: Record<string, string> }>) => alerts.map((x) => x.params.name ?? x.params.title);

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  for (const key of APPS) {
    const row = await t.prisma.appInstallation.findUnique({ where: { key }, select: { active: true } });
    previous[key] = row ? row.active : null;
    await t.prisma.appInstallation.upsert({ where: { key }, update: { active: true }, create: { key, active: true } });
  }
  a = await signUp(t, 'Alertas Financas A');
  b = await signUp(t, 'Alertas Financas B');
  householdA = (await t.prisma.householdMembership.findFirstOrThrow({ where: { userId: a.userId }, select: { householdId: true } }))
    .householdId;
  householdB = (await t.prisma.householdMembership.findFirstOrThrow({ where: { userId: b.userId }, select: { householdId: true } }))
    .householdId;
  const now = new Date();
  const today = todayIn('Europe/Lisbon', now);
  const soon = formatIso(addDays(today, 2));

  await t
    .http()
    .post('/api/v1/finance/calendar/events')
    .set('Cookie', a.cookie)
    .send({ title: 'Seguro sintetico', kind: 'INSURANCE', startDate: soon, amount: '40.00', currency: 'EUR' })
    .expect(201);

  const card = await t
    .http()
    .post('/api/v1/finance/cards')
    .set('Cookie', a.cookie)
    .send({ name: 'Cartao sintetico', currency: 'EUR', closingDay: 3, dueDay: 13 })
    .expect(201);
  cardId = card.body.id as string;
  await t.prisma.cardStatement.create({
    data: {
      id: newId(),
      cardId,
      periodStart: addDays(today, -40),
      periodEnd: addDays(today, -10),
      closingDate: addDays(today, -10),
      dueDate: addDays(today, 2),
      totalAmount: '120.00',
      currency: 'EUR',
    },
  });

  await t.prisma.reviewItem.create({
    data: { id: newId(), householdId: householdA, kind: 'DISCREPANCY', severity: 'HIGH', title: 'Cobranca sintetica acima do contrato' },
  });

  const item = await t.prisma.priceTrackingItem.create({
    data: {
      id: newId(),
      householdId: householdA,
      sourceUrl: 'https://loja.example/produto-sintetico',
      storeKey: 'structured-data',
      name: 'Produto sintetico',
    },
  });
  await t.prisma.priceTrackingAlert.create({
    data: { id: newId(), householdId: householdA, itemId: item.id, reason: 'PRICE_DROP', price: '19.90', currency: 'EUR' },
  });

  await t.prisma.freeOfferCatalogEntry.upsert({
    where: { key: GAME_KEY },
    update: { active: true, lastSeenAt: now },
    create: {
      key: GAME_KEY,
      supplier: 'epic',
      supplierId: 'alerts-itest-1',
      title: 'Jogo Sintetico',
      url: 'https://store.example/alerts-itest-1',
      kind: 'PERMANENT',
      currency: 'EUR',
      lastSeenAt: now,
    },
  });
  await t.prisma.wishlistEntry.create({
    data: { id: newId(), householdId: householdA, userId: a.userId, title: 'jogo sintetico', titleKey: 'jogo sintetico' },
  });

  await t.app.get(AlertCollector).run(now, [householdA, householdB]);
}, 60_000);

afterAll(async () => {
  // Reads go with their alerts (cascade). Only this file's households: the database is shared.
  await t?.prisma.alert.deleteMany({ where: { householdId: { in: [householdA, householdB] } } });
  if (cardId) await t?.prisma.cardStatement.deleteMany({ where: { cardId } });
  await t?.prisma.wishlistEntry.deleteMany({ where: { householdId: { in: [householdA, householdB] } } });
  await t?.prisma.priceTrackingAlert.deleteMany({ where: { householdId: householdA } });
  await t?.prisma.priceTrackingItem.deleteMany({ where: { householdId: householdA } });
  await t?.prisma.reviewItem.deleteMany({ where: { householdId: householdA } });
  await t?.prisma.freeOfferCatalogEntry.deleteMany({ where: { key: GAME_KEY } });
  for (const key of APPS) {
    if (previous[key] === null) await t?.prisma.appInstallation.deleteMany({ where: { key } });
    else await t?.prisma.appInstallation.update({ where: { key }, data: { active: previous[key] ?? false } });
  }
  await t?.close();
});

describe('finance, price and game alerts on the central list', () => {
  it('a household sees its bill, its review item, its price drop and its wished free game', async () => {
    const alerts = await list(a);
    expect(alerts.map((x) => x.kind)).toEqual(expect.arrayContaining(['BILL_DUE', 'REVIEW_ITEM', 'PRICE_DROP', 'GAME_WISHLIST_FREE']));
    expect(titles(alerts)).toEqual(
      expect.arrayContaining(['Seguro sintetico', 'Cobranca sintetica acima do contrato', 'Produto sintetico', 'Jogo Sintetico']),
    );
  });

  it('a card statement that is due carries the card name and the amount, not a sentence in one language', async () => {
    const statement = (await list(a)).find((x) => x.params.card !== undefined);
    expect(statement).toMatchObject({ kind: 'BILL_DUE', params: { card: 'Cartao sintetico', amount: '120.000000', currency: 'EUR' } });
    expect(statement?.params).not.toHaveProperty('name');
    expect((await list(b)).filter((x) => x.params.card !== undefined)).toEqual([]);
  });

  it('the other household sees none of them, and the free game only as a plain offer', async () => {
    const alerts = await list(b);
    expect(titles(alerts)).not.toContain('Seguro sintetico');
    expect(titles(alerts)).not.toContain('Cobranca sintetica acima do contrato');
    expect(titles(alerts)).not.toContain('Produto sintetico');
    expect(alerts.map((x) => x.kind)).not.toContain('GAME_WISHLIST_FREE');
    expect(alerts.map((x) => x.kind)).toContain('GAME_FREE');
  });

  it('a wished game is an alert for its person only, not for the other members of the household', async () => {
    const wished = (await list(a)).find((x) => x.kind === 'GAME_WISHLIST_FREE');
    expect(wished).toBeDefined();
    const other = await list(b);
    expect(other.filter((x) => x.kind === 'GAME_WISHLIST_FREE')).toHaveLength(0);
  });

  it('a read alert stays read when the sources are asked again', async () => {
    const bill = (await list(a)).find((x) => x.kind === 'BILL_DUE')!;
    await t
      .http()
      .post('/api/v1/alerts/read')
      .set('Cookie', a.cookie)
      .send({ ids: [bill.id] })
      .expect(204);
    await t.app.get(AlertCollector).run(new Date(), [householdA, householdB]);
    const again = (await list(a)).find((x) => x.id === bill.id);
    expect(again?.readAt).not.toBeNull();
  });
});
