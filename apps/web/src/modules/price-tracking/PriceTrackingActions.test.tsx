// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { PriceTrackingPage } from './PriceTrackingPage';
import { ME, mockApi, renderWithClient } from '../../test-utils';
import type { TrackedItemView } from './api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ID = '11111111-1111-4111-8111-111111111111';
const ITEM: TrackedItemView = {
  id: ID,
  sourceUrl: 'https://www.loja.example/teclado',
  name: 'Teclado',
  imageUrl: null,
  currency: 'EUR',
  lastPrice: '39.900000',
  availability: 'IN_STOCK',
  status: 'ACTIVE',
  targetPrice: null,
  targetCurrency: null,
  lastCheckedAt: '2026-12-24T10:00:00.000Z',
  lastFailureReason: null,
};
const list = (over: Partial<TrackedItemView> = {}) => ({ 'GET /price-tracking/items': { body: { items: [{ ...ITEM, ...over }] } } });
const sent = (calls: ReturnType<typeof mockApi>) => calls.filter((c) => c.method !== 'GET');

describe('PriceTrackingPage, adding a product', () => {
  const add = async (answer: { status?: number; body?: unknown }) => {
    const calls = mockApi({ 'GET /price-tracking/items': { body: { items: [] } }, 'POST /price-tracking/items': answer });
    renderWithClient(<PriceTrackingPage me={ME} />);
    const field = await screen.findByLabelText<HTMLInputElement>(/Endereço da página do produto/);
    fireEvent.change(field, { target: { value: ' https://loja.example/p ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Acompanhar produto' }));
    return { calls, field };
  };

  it('sends the address, clears the field and says when the price will be read', async () => {
    const { calls, field } = await add({ status: 202, body: { status: 'queued', item: ITEM } });
    expect((await screen.findByRole('status')).textContent).toContain('Produto adicionado');
    expect(sent(calls)).toEqual([{ method: 'POST', path: '/price-tracking/items', body: { url: 'https://loja.example/p' } }]);
    expect(field.value).toBe('');
  });

  it('says when the product was already on the list', async () => {
    await add({ status: 202, body: { status: 'existing', item: ITEM } });
    expect(await screen.findByText('Este produto já está na lista.')).toBeTruthy();
  });

  it('keeps the address and shows the reason when it is refused', async () => {
    const { field } = await add({ status: 400, body: { title: 'x', status: 400, messageCode: 'PRICE_TRACKING_URL_INVALID' } });
    expect(await screen.findByText(/O endereço não é aceite/)).toBeTruthy();
    expect(field.value).toContain('https://loja.example/p');
  });
});

describe('PriceTrackingPage, managing a product', () => {
  it('links to the shop in a new tab', async () => {
    mockApi(list());
    renderWithClient(<PriceTrackingPage me={ME} />);
    const link = await screen.findByRole('link', { name: 'Abrir em loja.example' });
    expect(link.getAttribute('href')).toBe(ITEM.sourceUrl);
    expect(link.getAttribute('rel')).toBe('noreferrer');
  });

  it.each([
    ['ACTIVE', 'Pausar Teclado', 'PAUSED'],
    ['PAUSED', 'Retomar Teclado', 'ACTIVE'],
  ] as const)('changes a product that is %s', async (status, button, next) => {
    const calls = mockApi({ ...list({ status }), [`PATCH /price-tracking/items/${ID}/status`]: { body: { item: ITEM } } });
    renderWithClient(<PriceTrackingPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: button }));
    await waitFor(() => expect(sent(calls)).toHaveLength(1));
    expect(sent(calls)[0]?.body).toEqual({ status: next });
  });

  it('offers a new try only when the shop refused the read', async () => {
    const calls = mockApi({
      ...list({ lastFailureReason: 'blocked' }),
      [`POST /price-tracking/items/${ID}/retry-store`]: { status: 202, body: {} },
    });
    renderWithClient(<PriceTrackingPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar ler de novo Teclado' }));
    await waitFor(() => expect(sent(calls)[0]?.path).toBe(`/price-tracking/items/${ID}/retry-store`));
  });

  it.each([{ lastFailureReason: 'timeout' }, { lastFailureReason: 'blocked', status: 'PAUSED' as const }])(
    'does not offer a new try for %o',
    async (over) => {
      mockApi(list(over));
      renderWithClient(<PriceTrackingPage me={ME} />);
      await screen.findByRole('row', { name: /Teclado/ });
      expect(screen.queryByRole('button', { name: /Tentar ler de novo/ })).toBeNull();
    },
  );

  it('removes only after the confirmation', async () => {
    const calls = mockApi({ ...list(), [`DELETE /price-tracking/items/${ID}`]: { status: 204 } });
    renderWithClient(<PriceTrackingPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remover Teclado' }));
    expect(sent(calls)).toHaveLength(0);
    const dialog = screen.getByRole('dialog', { name: 'Remover Teclado?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remover' }));
    await waitFor(() => expect(sent(calls)[0]).toMatchObject({ method: 'DELETE', path: `/price-tracking/items/${ID}` }));
  });

  it('keeps the product when the removal is not confirmed', async () => {
    const calls = mockApi(list());
    renderWithClient(<PriceTrackingPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remover Teclado' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Voltar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent(calls)).toHaveLength(0);
  });

  it('lets a member pause but not remove, and a reader do neither nor add', async () => {
    mockApi(list());
    const first = renderWithClient(<PriceTrackingPage me={{ ...ME, role: 'MEMBER' }} />);
    expect(await screen.findByRole('button', { name: 'Pausar Teclado' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remover Teclado' })).toBeNull();
    first.unmount();

    renderWithClient(<PriceTrackingPage me={{ ...ME, role: 'VIEWER', readOnly: true }} />);
    await screen.findByRole('row', { name: /Teclado/ });
    expect(screen.queryByRole('button', { name: 'Pausar Teclado' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Acompanhar produto' })).toBeNull();
  });
});
