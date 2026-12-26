// @vitest-environment jsdom
/**
 * Taxas de câmbio: a lista chega por páginas e "Carregar mais" traz a seguinte.
 * Antes, o servidor cortava em silêncio aos 500 registos.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { RatesPage } from './RatesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const rate = (n: number) => ({
  id: `rate-${n}`,
  fromCurrency: 'BRL',
  toCurrency: 'EUR',
  rate: '0.1650',
  referenceDate: '2026-12-01',
  source: `Fonte ficticia ${n}`,
  note: null,
  createdAt: '2026-12-01T10:00:00.000Z',
});

describe('RatesPage — paginação', () => {
  it('uma falha em "Carregar mais" mantém as taxas já mostradas e diz o que falhou', async () => {
    mockApi({
      'GET /finance/exchange-rates': { body: { items: [rate(1), rate(2)], nextCursor: 'rate-2' } },
      'GET /finance/exchange-rates?cursor=rate-2': { status: 500, body: { title: 'Falha interna', status: 500 } },
    });

    renderWithClient(<RatesPage me={ME} />);

    expect(await screen.findByText('Fonte ficticia 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));

    expect(await screen.findByText('Falha interna')).toBeTruthy();
    expect(screen.getByText('Fonte ficticia 1')).toBeTruthy();
    expect(screen.getByText('Fonte ficticia 2')).toBeTruthy();
  });

  it('mostra a primeira página e pede a seguinte com "Carregar mais"', async () => {
    const calls = mockApi({
      'GET /finance/exchange-rates': { body: { items: [rate(1), rate(2)], nextCursor: 'rate-2' } },
      'GET /finance/exchange-rates?cursor=rate-2': { body: { items: [rate(3)], nextCursor: null } },
    });

    renderWithClient(<RatesPage me={ME} />);

    expect(await screen.findByText('Fonte ficticia 1')).toBeTruthy();
    expect(screen.getByText('Fonte ficticia 2')).toBeTruthy();
    expect(screen.queryByText('Fonte ficticia 3')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));

    expect(await screen.findByText('Fonte ficticia 3')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull());
    expect(calls.filter((c) => c.method === 'GET').map((c) => c.path)).toEqual([
      '/finance/exchange-rates',
      '/finance/exchange-rates?cursor=rate-2',
    ]);
  });
});
