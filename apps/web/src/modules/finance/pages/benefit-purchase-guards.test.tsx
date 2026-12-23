// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { BenefitCardsPage } from './BenefitCardsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { BenefitOverview } from '../../../lib/benefits';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// A card with 120 EUR of balance: the purchases below test both sides of it.
const overview = (balance: string): BenefitOverview => ({
  period: { from: '2026-12-01', to: '2026-12-31' },
  cards: [
    {
      id: 'c1',
      name: 'Refeição Teste',
      currency: 'EUR',
      country: 'PT',
      issuerName: null,
      lastFour: null,
      holderPersonId: null,
      status: 'ACTIVE',
      notes: null,
      openingBalance: '0.000000',
      hasMovements: true,
      balance,
      expectedTopUp: null,
      month: { topUps: '0.000000', spent: '0.000000', topUpDifference: null },
      validity: { withoutValidity: '0', scheduled: [], expiringSoon: [], expired: '0', alert: false },
      validityAlertDays: 30,
    },
  ],
  totalsByCurrency: [{ currency: 'EUR', balance }],
  monthByCategory: [],
});

function openPurchase(balance: string) {
  const calls = mockApi({
    'GET /finance/benefit-cards': { body: overview(balance) },
    'GET /people': { body: [] },
    'GET /finance/accounts': { body: [] },
    'GET /finance/categories/flat': {
      body: [{ id: 'cat1', name: 'Restaurantes', type: 'EXPENSE', parentId: 'p1', path: 'Alimentação / Restaurantes' }],
    },
    'GET /finance/benefit-cards/c1/movements': { body: { movements: [] } },
    'GET /finance/benefit-cards/c1/top-up-matches': { body: { cardId: 'c1', currency: 'EUR', matches: [] } },
    'POST /finance/benefit-cards/c1/purchases': { status: 201, body: {} },
  });
  renderWithClient(<BenefitCardsPage me={ME} />);
  return calls;
}

async function fillPurchase({ amount, category }: { amount: string; category: boolean }) {
  fireEvent.click(await screen.findByRole('button', { name: /Refeição Teste/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Registar compra' }));
  const form = await waitFor(() => {
    const f = document.querySelector('form.card h2');
    if (!f || f.textContent !== 'Compra') throw new Error('purchase form not open');
    return f.closest('form')!;
  });
  fireEvent.change(form.querySelector('#pu-amount') as HTMLInputElement, { target: { value: amount } });
  fireEvent.change(form.querySelector('#pu-desc') as HTMLInputElement, { target: { value: 'Almoço teste' } });
  if (category) fireEvent.change(form.querySelector('#pu-cat') as HTMLSelectElement, { target: { value: 'cat1' } });
  return form;
}

const purchasesSent = (calls: ReturnType<typeof mockApi>) =>
  calls.filter((c) => c.method === 'POST' && c.path === '/finance/benefit-cards/c1/purchases');

describe('purchase form guards on a meal benefit card', () => {
  it('says why nothing was saved when no category is chosen, instead of a silent tooltip', async () => {
    const calls = openPurchase('120.000000');
    const form = await fillPurchase({ amount: '20,00', category: false });
    fireEvent.submit(form);
    expect(await screen.findByText('Escolha uma categoria para registar a compra.')).toBeTruthy();
    expect(purchasesSent(calls)).toHaveLength(0);
  });

  it('asks before a purchase that leaves the card balance negative, and saves only when confirmed', async () => {
    const calls = openPurchase('120.000000');
    const form = await fillPurchase({ amount: '150,00', category: true });
    fireEvent.submit(form);
    expect(await screen.findByText('Esta compra deixa o saldo negativo')).toBeTruthy();
    expect(purchasesSent(calls)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Registar mesmo assim' }));
    await waitFor(() => expect(purchasesSent(calls)).toHaveLength(1));
  });

  it('saves a purchase within the balance straight away, with no question', async () => {
    const calls = openPurchase('120.000000');
    const form = await fillPurchase({ amount: '45,50', category: true });
    fireEvent.submit(form);
    await waitFor(() => expect(purchasesSent(calls)).toHaveLength(1));
    expect(screen.queryByText('Esta compra deixa o saldo negativo')).toBeNull();
  });
});
