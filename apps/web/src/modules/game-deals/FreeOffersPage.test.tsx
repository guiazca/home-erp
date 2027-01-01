// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { FreeOffersPage } from './FreeOffersPage';
import { ME, mockApi, renderWithClient } from '../../test-utils';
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
  stores: [],
  ...over,
});

describe('FreeOffersPage', () => {
  it('lists each free offer with its kind and an eligible label', async () => {
    mockApi({ 'GET /game-deals/free-offers': { body: read([offer()]) } });
    renderWithClient(<FreeOffersPage me={ME} />);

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
    renderWithClient(<FreeOffersPage me={ME} />);

    const row = await screen.findByRole('row', { name: /Jogo sintético A/ });
    expect(within(row).getByText(label)).toBeTruthy();
    expect(within(row).getByText(explanation)).toBeTruthy();
  });

  it('links each offer to the store page', async () => {
    mockApi({ 'GET /game-deals/free-offers': { body: read([offer()]) } });
    renderWithClient(<FreeOffersPage me={ME} />);

    const link = await screen.findByRole('link', { name: 'Ver na loja Jogo sintético A' });
    expect(link.getAttribute('href')).toBe('https://store.example.test/p/synthetic-a');
  });

  it('says the store lists no free game, without calling it a failure', async () => {
    mockApi({ 'GET /game-deals/free-offers': { body: read([], { noOffers: true }) } });
    renderWithClient(<FreeOffersPage me={ME} />);

    expect(await screen.findByText(/A loja não indica nenhum jogo grátis neste momento/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the empty state when no offer is active', async () => {
    mockApi({ 'GET /game-deals/free-offers': { body: read([]) } });
    renderWithClient(<FreeOffersPage me={ME} />);

    expect(await screen.findByText('De momento não há ofertas grátis ativas.')).toBeTruthy();
  });

  it.each([
    ['was never read', { lastReadAt: null }, /ainda não foi lida/],
    ['could not be read', { lastReadAt: null, readFailed: true }, /Não foi possível ler a loja/],
    ['could not be read again', { readFailed: true }, /pode estar desatualizada/],
  ])('does not say there are no offers when the store %s', async (_case, over, text) => {
    mockApi({ 'GET /game-deals/free-offers': { body: read([], over) } });
    renderWithClient(<FreeOffersPage me={ME} />);

    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByText('De momento não há ofertas grátis ativas.')).toBeNull();
  });

  it('opens the store to claim, and shows the game as owned once the person marks it', async () => {
    let claimed = false;
    const calls = mockApi({
      'GET /game-deals/free-offers': () => ({
        body: read([offer(claimed ? { eligibility: { status: 'blocked', reason: 'already-owned' } } : {})]),
      }),
      'PUT /game-deals/free-offers/epic%3Asynthetic-a/claimed': () => {
        claimed = true;
        return { status: 204 };
      },
    });
    renderWithClient(<FreeOffersPage me={ME} />);

    const claim = await screen.findByRole('link', { name: /^Resgatar Jogo sintético A/ });
    expect(claim.getAttribute('href')).toBe('https://store.example.test/p/synthetic-a');
    fireEvent.click(screen.getByRole('button', { name: 'Marcar Jogo sintético A como resgatado' }));

    expect(await screen.findByRole('button', { name: 'Desmarcar Jogo sintético A como resgatado' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Resgatar/ })).toBeNull();
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
  });

  it('lets a read-only person open the store but not mark the game', async () => {
    mockApi({ 'GET /game-deals/free-offers': { body: read([offer()]) } });
    renderWithClient(<FreeOffersPage me={{ ...ME, readOnly: true }} />);

    expect(await screen.findByRole('link', { name: /^Resgatar/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Marcar/ })).toBeNull();
  });

  it('says when the mark could not be saved', async () => {
    mockApi({
      'GET /game-deals/free-offers': { body: read([offer()]) },
      'PUT /game-deals/free-offers/epic%3Asynthetic-a/claimed': {
        status: 404,
        body: { title: 'Não encontrado', detail: 'Esta oferta já não está na lista.', status: 404 },
      },
    });
    renderWithClient(<FreeOffersPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Marcar/ }));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('shows the last read of each store, so an old list is not taken for a current one', async () => {
    mockApi({
      'GET /game-deals/free-offers': {
        body: read([offer()], {
          stores: [
            { supplier: 'epic', lastReadAt: '2026-12-29T12:00:00.000Z', readFailed: false, noOffers: false },
            { supplier: 'steam', lastReadAt: null, readFailed: true, noOffers: false },
          ],
        }),
      },
    });
    renderWithClient(<FreeOffersPage me={ME} />);

    const list = await screen.findByRole('list', { name: 'Estado das lojas' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toMatch(/Epic Games Store: lida em/);
    expect(items[1]?.textContent).toMatch(/Steam: a última leitura falhou/);
  });
});
