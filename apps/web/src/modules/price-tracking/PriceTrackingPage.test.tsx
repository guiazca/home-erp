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

function item(over: Partial<TrackedItemView> = {}): TrackedItemView {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    sourceUrl: 'https://pt.aliexpress.com/item/1005000000000001.html',
    name: 'Teclado mecânico',
    imageUrl: null,
    currency: 'EUR',
    lastPrice: '39.900000',
    availability: 'IN_STOCK',
    targetPrice: '35.000000',
    targetCurrency: 'EUR',
    lastCheckedAt: '2026-12-24T10:00:00.000Z',
    lastFailureReason: null,
    ...over,
  };
}

const HISTORY = '/price-tracking/items/11111111-1111-4111-8111-111111111111/observations';
const TARGET = '/price-tracking/items/11111111-1111-4111-8111-111111111111/target';

describe('PriceTrackingPage', () => {
  it('lists the tracked items with price, target and last check', async () => {
    mockApi({ 'GET /price-tracking/items': { body: { items: [item()] } } });
    renderWithClient(<PriceTrackingPage me={ME} />);

    const row = await screen.findByRole('row', { name: /Teclado mecânico/ });
    expect(within(row).getByText('39,90 €')).toBeTruthy();
    expect(within(row).getByText('35,00 €')).toBeTruthy();
  });

  it('says so when nothing is being tracked', async () => {
    mockApi({ 'GET /price-tracking/items': { body: { items: [] } } });
    renderWithClient(<PriceTrackingPage me={ME} />);

    expect(await screen.findByText('Ainda não acompanha nenhum produto.')).toBeTruthy();
  });

  it('shows a failure message when the list cannot be loaded', async () => {
    mockApi({ 'GET /price-tracking/items': { status: 500, body: { title: 'Erro', status: 500 } } });
    renderWithClient(<PriceTrackingPage me={ME} />);

    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('shows the price history of a chosen item, oldest first', async () => {
    mockApi({
      'GET /price-tracking/items': { body: { items: [item()] } },
      [`GET ${HISTORY}`]: {
        body: {
          observations: [
            {
              id: 'o1',
              price: '42.000000',
              currency: 'EUR',
              availability: 'IN_STOCK',
              checkedAt: '2026-12-20T10:00:00.000Z',
              origin: 'fetch',
            },
            {
              id: 'o2',
              price: '39.900000',
              currency: 'EUR',
              availability: 'IN_STOCK',
              checkedAt: '2026-12-24T10:00:00.000Z',
              origin: 'ai',
            },
          ],
        },
      },
    });
    renderWithClient(<PriceTrackingPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Ver histórico de Teclado mecânico' }));

    const history = await screen.findByRole('table', { name: 'Histórico de preços' });
    const prices = within(history)
      .getAllByRole('row')
      .slice(1)
      .map((r) => r.textContent ?? '');
    expect(prices[0]).toContain('42,00\u00a0€');
    expect(prices[1]).toContain('39,90\u00a0€');
    expect(prices[0]).toContain('Lido na loja');
    expect(prices[1]).toContain('Indicado por IA');
  });

  it('marks an item with no price yet as not checked, without inventing a number', async () => {
    mockApi({ 'GET /price-tracking/items': { body: { items: [item({ lastPrice: null, lastCheckedAt: null })] } } });
    renderWithClient(<PriceTrackingPage me={ME} />);

    const row = await screen.findByRole('row', { name: /Teclado mecânico/ });
    // Price and last check both say "not checked": nothing is invented for either.
    expect(within(row).getAllByText('Ainda não verificado')).toHaveLength(2);
    expect(within(row).queryByText(/null/)).toBeNull();
  });

  it('sets the target with the item currency and refreshes the list', async () => {
    const calls = mockApi({
      'GET /price-tracking/items': { body: { items: [item({ targetPrice: null, targetCurrency: null })] } },
      [`PATCH ${TARGET}`]: { status: 204 },
    });
    renderWithClient(<PriceTrackingPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Definir preço-alvo de Teclado mecânico' }));
    fireEvent.change(screen.getByLabelText('Preço-alvo de Teclado mecânico'), { target: { value: '1.234,50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar preço-alvo' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.body).toEqual({ targetPrice: '1234.50', targetCurrency: 'EUR' });
  });

  it('clears the target by sending nulls for both fields', async () => {
    const calls = mockApi({
      'GET /price-tracking/items': { body: { items: [item()] } },
      [`PATCH ${TARGET}`]: { status: 204 },
    });
    renderWithClient(<PriceTrackingPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Definir preço-alvo de Teclado mecânico' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remover preço-alvo' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ targetPrice: null, targetCurrency: null });
  });

  it('shows the refusal when the API rejects the target value', async () => {
    mockApi({
      'GET /price-tracking/items': { body: { items: [item()] } },
      [`PATCH ${TARGET}`]: { status: 400, body: { title: 'Pedido inválido', status: 400, detail: 'Preço-alvo recusado.' } },
    });
    renderWithClient(<PriceTrackingPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Definir preço-alvo de Teclado mecânico' }));
    fireEvent.change(screen.getByLabelText('Preço-alvo de Teclado mecânico'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar preço-alvo' }));

    expect(await screen.findByText('Preço-alvo recusado.')).toBeTruthy();
  });

  it('does not offer a target for an item that has no currency yet', async () => {
    mockApi({ 'GET /price-tracking/items': { body: { items: [item({ currency: null, lastPrice: null })] } } });
    renderWithClient(<PriceTrackingPage me={ME} />);

    expect(await screen.findByText('Defina o preço-alvo depois da primeira verificação.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Definir preço-alvo de Teclado mecânico' })).toBeNull();
  });

  it('does not offer the target to a read-only member', async () => {
    mockApi({ 'GET /price-tracking/items': { body: { items: [item()] } } });
    renderWithClient(<PriceTrackingPage me={{ ...ME, readOnly: true }} />);

    await screen.findByRole('row', { name: /Teclado mecânico/ });
    expect(screen.queryByRole('button', { name: 'Definir preço-alvo de Teclado mecânico' })).toBeNull();
  });
});

describe('PriceTrackingPage history chart', () => {
  it('draws the price evolution above the history table once it loads', async () => {
    mockApi({
      'GET /price-tracking/items': { body: { items: [item()] } },
      [`GET ${HISTORY}`]: {
        body: {
          observations: [
            {
              id: 'o1',
              price: '42.000000',
              currency: 'EUR',
              availability: 'IN_STOCK',
              checkedAt: '2026-12-20T10:00:00.000Z',
              origin: 'fetch',
            },
            {
              id: 'o2',
              price: '39.900000',
              currency: 'EUR',
              availability: 'IN_STOCK',
              checkedAt: '2026-12-24T10:00:00.000Z',
              origin: 'fetch',
            },
          ],
        },
      },
    });
    renderWithClient(<PriceTrackingPage me={ME} />);

    const row = await screen.findByRole('row', { name: /Teclado mecânico/ });
    fireEvent.click(within(row).getByRole('button', { name: /Ver histórico de Teclado mecânico/ }));

    const chart = await screen.findByRole('img', { name: 'Evolução do preço' });
    expect(chart.querySelectorAll('circle')).toHaveLength(2);
    expect(chart.querySelector('[data-testid="target-line"]')).not.toBeNull();
  });
});

describe('PriceTrackingPage, why a product was not read', () => {
  const rowFor = async (over: Partial<TrackedItemView> & { status?: string }) => {
    mockApi({ 'GET /price-tracking/items': { body: { items: [item(over)] } } });
    renderWithClient(<PriceTrackingPage me={ME} />);
    return screen.findByRole('row', { name: /Teclado mecânico/ });
  };

  it.each([
    ['pending', 'Em fila. Será lido em breve'],
    ['deferred', 'Próxima leitura em breve'],
    ['rate-limited', 'A loja limitou os pedidos. Tentamos mais tarde'],
    ['challenge', 'A loja não permite a leitura automática'],
    ['blocked', 'A loja não permite a leitura automática'],
    ['price-not-found', 'Não encontrámos o preço nesta página'],
    ['currency-not-found', 'Não encontrámos o preço nesta página'],
    ['timeout', 'Não foi possível ler a página'],
  ])('explains the reason %s', async (lastFailureReason, message) => {
    const row = await rowFor({ lastFailureReason });
    expect(within(row).getByText(message)).toBeTruthy();
  });

  it('adds no line after a successful read', async () => {
    const row = await rowFor({ lastFailureReason: null });
    expect(within(row).queryByText(/Não foi possível|Próxima leitura|Em fila/)).toBeNull();
  });

  it('does not promise a next read for a paused product', async () => {
    const row = await rowFor({ lastFailureReason: 'pending', status: 'PAUSED' });
    expect(within(row).queryByText(/Em fila/)).toBeNull();
  });
});
