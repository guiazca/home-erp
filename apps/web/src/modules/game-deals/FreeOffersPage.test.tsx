// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { FreeOffersPage } from './FreeOffersPage';
import { mockApi, renderWithClient } from '../../test-utils';
import type { FreeOffersResponse, FreeOfferView } from './api';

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

const read = (offers: FreeOfferView[], over: Partial<FreeOffersResponse> = {}): FreeOffersResponse => ({
  offers,
  lastReadAt: '2026-12-29T12:00:00.000Z',
  readFailed: false,
  noOffers: false,
  ...over,
});

describe('FreeOffersPage', () => {
  it('lists each free offer with its kind and an eligible label', async () => {
    mockApi({ 'GET /game-deals/free-offers': { body: read([offer()]) } });
    renderWithClient(<FreeOffersPage />);

    const row = await screen.findByRole('row', { name: /Jogo sintético A/ });
    expect(within(row).getByText('Para conservar')).toBeTruthy();
    expect(within(row).getByText('Grátis agora')).toBeTruthy();
    expect(within(row).getByText(/^05\/01\/27/)).toBeTruthy();
  });

  it.each([
    ['not-free', 'Tem preço', /A loja está a cobrar/],
    ['subscription-required', 'Exige subscrição', /só para quem paga uma subscrição/],
    ['expired', 'Expirado', /já terminou/],
    ['already-owned', 'Já possui', /já está na sua biblioteca/],
    ['unsupported-currency', 'Moeda não suportada', /não está em euros/],
  ] as const)('explains why an offer cannot be claimed (%s) instead of hiding it', async (reason, label, explanation) => {
    mockApi({ 'GET /game-deals/free-offers': { body: read([offer({ eligibility: { status: 'blocked', reason } })]) } });
    renderWithClient(<FreeOffersPage />);

    const row = await screen.findByRole('row', { name: /Jogo sintético A/ });
    expect(within(row).getByText(label)).toBeTruthy();
    expect(within(row).getByText(explanation)).toBeTruthy();
  });

  it('links each offer to the store page', async () => {
    mockApi({ 'GET /game-deals/free-offers': { body: read([offer()]) } });
    renderWithClient(<FreeOffersPage />);

    const link = await screen.findByRole('link', { name: 'Ver na loja Jogo sintético A' });
    expect(link.getAttribute('href')).toBe('https://store.example.test/p/synthetic-a');
  });

  it('says the store lists no free game, without calling it a failure', async () => {
    mockApi({ 'GET /game-deals/free-offers': { body: read([], { noOffers: true }) } });
    renderWithClient(<FreeOffersPage />);

    expect(await screen.findByText(/A loja não indica nenhum jogo grátis neste momento/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the empty state when no offer is active', async () => {
    mockApi({ 'GET /game-deals/free-offers': { body: read([]) } });
    renderWithClient(<FreeOffersPage />);

    expect(await screen.findByText('De momento não há ofertas grátis ativas.')).toBeTruthy();
  });

  it.each([
    ['was never read', { lastReadAt: null }, /ainda não foi lida/],
    ['could not be read', { lastReadAt: null, readFailed: true }, /Não foi possível ler a loja/],
    ['could not be read again', { readFailed: true }, /pode estar desatualizada/],
  ])('does not say there are no offers when the store %s', async (_case, over, text) => {
    mockApi({ 'GET /game-deals/free-offers': { body: read([], over) } });
    renderWithClient(<FreeOffersPage />);

    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByText('De momento não há ofertas grátis ativas.')).toBeNull();
  });
});
