// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { FreeOffersPage } from './FreeOffersPage';
import { mockApi, renderWithClient } from '../../test-utils';
import type { FreeOfferView } from './api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function offer(over: Partial<FreeOfferView> = {}): FreeOfferView {
  return {
    key: 'epic:synthetic-a',
    supplier: 'epic',
    supplierId: 'synthetic-a',
    title: 'Jogo sintético A',
    url: 'https://store.example.test/p/synthetic-a',
    kind: 'permanent',
    startsAt: null,
    endsAt: '2027-01-05T16:00:00.000Z',
    eligibility: { status: 'eligible' },
    ...over,
  };
}

describe('FreeOffersPage', () => {
  it('lists each free offer with its kind and an eligible label', async () => {
    mockApi({ 'GET /game-deals/free-offers': { body: { offers: [offer()] } } });
    renderWithClient(<FreeOffersPage />);

    const row = await screen.findByRole('row', { name: /Jogo sintético A/ });
    expect(within(row).getByText('Para conservar')).toBeTruthy();
    expect(within(row).getByText('Pode ser resgatado')).toBeTruthy();
  });

  it('shows the reason an offer cannot be claimed instead of hiding it', async () => {
    mockApi({
      'GET /game-deals/free-offers': {
        body: { offers: [offer({ eligibility: { status: 'blocked', reason: 'already-owned' } })] },
      },
    });
    renderWithClient(<FreeOffersPage />);

    const row = await screen.findByRole('row', { name: /Jogo sintético A/ });
    expect(within(row).getByText('Já possui')).toBeTruthy();
  });

  it('links each offer to the store page', async () => {
    mockApi({ 'GET /game-deals/free-offers': { body: { offers: [offer()] } } });
    renderWithClient(<FreeOffersPage />);

    const link = await screen.findByRole('link', { name: 'Ver na loja Jogo sintético A' });
    expect(link.getAttribute('href')).toBe('https://store.example.test/p/synthetic-a');
  });

  it('shows the empty state when no offer is active', async () => {
    mockApi({ 'GET /game-deals/free-offers': { body: { offers: [] } } });
    renderWithClient(<FreeOffersPage />);

    expect(await screen.findByText('De momento não há ofertas grátis ativas.')).toBeTruthy();
  });
});
