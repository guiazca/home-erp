import { describe, expect, it } from 'vitest';
import { priceAlertDrafts, type PriceAlertRow } from './price-alert-drafts';

const NOW = new Date('2027-01-10T08:00:00Z');
const DAY = 86_400_000;

const row = (over: Partial<PriceAlertRow> = {}): PriceAlertRow => ({
  id: 'p1',
  itemId: 'i1',
  reason: 'PRICE_DROP',
  price: '19.90',
  currency: 'EUR',
  createdAt: new Date(NOW.getTime() - DAY),
  name: 'Auscultadores',
  sourceUrl: 'https://loja.example/produto',
  ...over,
});

describe('priceAlertDrafts', () => {
  it('shows an unread alert from the last seven days, named and priced', () => {
    expect(priceAlertDrafts([row()], NOW)).toEqual([
      {
        key: 'price:p1',
        kind: 'PRICE_DROP',
        params: { name: 'Auscultadores', amount: '19.90', currency: 'EUR' },
        link: '/acompanhamento-precos',
      },
    ]);
  });

  it('keeps an alert exactly seven days old and drops the one before', () => {
    expect(priceAlertDrafts([row({ createdAt: new Date(NOW.getTime() - 7 * DAY) })], NOW)).toHaveLength(1);
    expect(priceAlertDrafts([row({ createdAt: new Date(NOW.getTime() - 7 * DAY - 1) })], NOW)).toEqual([]);
  });

  it('keeps one alert per product: the newest reading', () => {
    const older = row({ id: 'old', createdAt: new Date(NOW.getTime() - 3 * DAY), price: '30.00' });
    const newer = row({ id: 'new', createdAt: new Date(NOW.getTime() - DAY), price: '19.90' });
    expect(priceAlertDrafts([older, newer], NOW).map((d) => d.key)).toEqual(['price:new']);
  });

  it('within one reading, a target reached beats a drop', () => {
    const drop = row({ id: 'drop', reason: 'PRICE_DROP' });
    const target = row({ id: 'target', reason: 'TARGET_REACHED' });
    const [draft] = priceAlertDrafts([drop, target], NOW);
    expect(draft).toMatchObject({ key: 'price:target', kind: 'PRICE_TARGET' });
  });

  it('names a product without a name by the host of its address, and not the whole address', () => {
    const [draft] = priceAlertDrafts([row({ name: null })], NOW);
    expect(draft?.params.name).toBe('loja.example');
  });

  it('keeps each product apart', () => {
    const a = row({ id: 'a', itemId: 'i-a' });
    const b = row({ id: 'b', itemId: 'i-b' });
    expect(
      priceAlertDrafts([a, b], NOW)
        .map((d) => d.key)
        .sort(),
    ).toEqual(['price:a', 'price:b']);
  });
});
