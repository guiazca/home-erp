// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AlertsPanel } from './AlertsPanel';
import { mockApi, renderWithClient } from '../../test-utils';
import type { PriceAlert, TrackedItemView } from './api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ITEM_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';

const ITEMS: TrackedItemView[] = [
  {
    id: ITEM_ID,
    sourceUrl: 'https://www.example-shop.test/produto/1',
    name: 'Teclado mecânico',
    imageUrl: null,
    currency: 'EUR',
    lastPrice: '33.900000',
    availability: 'IN_STOCK',
    targetPrice: '35.000000',
    targetCurrency: 'EUR',
    lastCheckedAt: '2026-12-24T10:00:00.000Z',
    lastFailureReason: null,
  },
  {
    id: OTHER_ID,
    sourceUrl: 'https://www.example-shop.test/produto/2',
    name: null,
    imageUrl: null,
    currency: 'EUR',
    lastPrice: '12.500000',
    availability: 'IN_STOCK',
    targetPrice: null,
    targetCurrency: null,
    lastCheckedAt: '2026-12-25T10:00:00.000Z',
    lastFailureReason: null,
  },
];

function alert(over: Partial<PriceAlert> = {}): PriceAlert {
  return {
    id: 'a1',
    itemId: ITEM_ID,
    reason: 'TARGET_REACHED',
    price: '33.900000',
    currency: 'EUR',
    createdAt: '2026-12-26T10:00:00.000Z',
    readAt: null,
    ...over,
  };
}

const ALERTS = '/price-tracking/alerts';
const READ_A1 = '/price-tracking/alerts/a1/read';

describe('AlertsPanel', () => {
  it('lists alerts newest first, with the product name, the reason and the price', async () => {
    mockApi({
      [`GET ${ALERTS}`]: {
        body: {
          alerts: [
            alert({
              id: 'a2',
              reason: 'PRICE_DROP',
              price: '12.500000',
              currency: 'EUR',
              itemId: OTHER_ID,
              readAt: '2026-12-27T10:00:00.000Z',
            }),
            alert(),
          ],
        },
      },
    });
    renderWithClient(<AlertsPanel items={ITEMS} writable />);

    const list = await screen.findByRole('list', { name: 'Alertas de preço' });
    const entries = within(list)
      .getAllByRole('listitem')
      .map((li) => li.textContent ?? '');
    expect(entries).toHaveLength(2);
    expect(entries[0]).toContain('Produto sem nome');
    expect(entries[0]).toContain('O preço baixou');
    expect(entries[0]).toContain('12,50\u00a0€');
    expect(entries[1]).toContain('Teclado mecânico');
    expect(entries[1]).toContain('Atingiu o preço-alvo');
  });

  it('marks unread alerts and lets the user mark one as read', async () => {
    const calls = mockApi({
      [`GET ${ALERTS}`]: { body: { alerts: [alert()] } },
      [`PATCH ${READ_A1}`]: { body: { alert: alert({ readAt: '2026-12-28T10:00:00.000Z' }) } },
    });
    renderWithClient(<AlertsPanel items={ITEMS} writable />);

    expect(await screen.findByText('Por ler')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como lido: Teclado mecânico' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.path).toBe(READ_A1);
  });

  it('does not offer to mark an alert that was already read', async () => {
    mockApi({ [`GET ${ALERTS}`]: { body: { alerts: [alert({ readAt: '2026-12-27T10:00:00.000Z' })] } } });
    renderWithClient(<AlertsPanel items={ITEMS} writable />);

    await screen.findByRole('list', { name: 'Alertas de preço' });
    expect(screen.queryByRole('button', { name: /Marcar como lido/ })).toBeNull();
    expect(screen.queryByText('Por ler')).toBeNull();
  });

  it('says so when there are no alerts, without showing an empty list', async () => {
    mockApi({ [`GET ${ALERTS}`]: { body: { alerts: [] } } });
    renderWithClient(<AlertsPanel items={ITEMS} writable />);

    expect(await screen.findByText('Ainda não há alertas de preço.')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Alertas de preço' })).toBeNull();
  });

  it('shows a failure message when the alerts cannot be loaded', async () => {
    mockApi({ [`GET ${ALERTS}`]: { status: 500, body: { title: 'Erro', status: 500 } } });
    renderWithClient(<AlertsPanel items={ITEMS} writable />);

    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('does not offer to mark as read to a read-only member, who still sees the alert as unread', async () => {
    mockApi({ [`GET ${ALERTS}`]: { body: { alerts: [alert()] } } });
    renderWithClient(<AlertsPanel items={ITEMS} writable={false} />);

    expect(await screen.findByText('Por ler')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Marcar como lido/ })).toBeNull();
  });

  it('says so when marking as read fails', async () => {
    mockApi({
      [`GET ${ALERTS}`]: { body: { alerts: [alert()] } },
      [`PATCH ${READ_A1}`]: { status: 500, body: { title: 'Erro', status: 500 } },
    });
    renderWithClient(<AlertsPanel items={ITEMS} writable />);

    fireEvent.click(await screen.findByRole('button', { name: 'Marcar como lido: Teclado mecânico' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
