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

function openPurchase(balance: string, preview: { status?: number; body?: unknown } = {}) {
  const calls = mockApi({
    'GET /finance/benefit-cards': { body: overview(balance) },
    'GET /people': { body: [] },
    'GET /finance/accounts': { body: [] },
    'GET /finance/categories/flat': {
      body: [{ id: 'cat1', name: 'Restaurantes', type: 'EXPENSE', parentId: 'p1', path: 'Alimentação / Restaurantes' }],
    },
    'GET /finance/benefit-cards/c1/movements': { body: { movements: [] } },
    'GET /finance/benefit-cards/c1/top-up-matches': { body: { cardId: 'c1', currency: 'EUR', matches: [] } },
    'GET /finance/benefit-cards/c1/payment-accounts': { body: [{ id: 'bank1', name: 'Conta Banco' }] },
    'POST /finance/benefit-cards/c1/purchases/preview': preview,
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
    // The card moved since the page was read: the question uses the numbers of the server, not 120 - 150.
    const calls = openPurchase('120.000000', {
      body: { cardAmount: '150.000000', balance: '100.000000', balanceAfter: '-50.000000', overdraws: true },
    });
    const form = await fillPurchase({ amount: '150,00', category: true });
    fireEvent.submit(form);
    expect(await screen.findByText('Esta compra deixa o saldo negativo')).toBeTruthy();
    expect(screen.getByRole('dialog').textContent).toMatch(/100,00.*-50,00/);
    expect(purchasesSent(calls)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Registar mesmo assim' }));
    await waitFor(() => expect(purchasesSent(calls)).toHaveLength(1));
  });

  it('saves a purchase within the balance straight away, with no question', async () => {
    const calls = openPurchase('120.000000', {
      body: { cardAmount: '45.500000', balance: '120.000000', balanceAfter: '74.500000', overdraws: false },
    });
    const form = await fillPurchase({ amount: '45,50', category: true });
    fireEvent.submit(form);
    await waitFor(() => expect(purchasesSent(calls)).toHaveLength(1));
    expect(screen.queryByText('Esta compra deixa o saldo negativo')).toBeNull();
  });

  // WEB-03-02: the page worked out the share itself, and took it as zero when the other payment was too high.
  it('sends the other payment to the check, and shows the refusal of the server without saving', async () => {
    const calls = openPurchase('120.000000', {
      status: 400,
      body: { title: 'Pedido inválido', status: 400, detail: 'Outro pagamento demasiado alto fictício.' },
    });
    const form = await fillPurchase({ amount: '20,00', category: true });
    fireEvent.click(form.querySelector('#pu-mixed') as HTMLInputElement);
    await screen.findByRole('option', { name: 'Conta Banco' });
    fireEvent.change(form.querySelector('#pu-other-acc') as HTMLSelectElement, { target: { value: 'bank1' } });
    fireEvent.change(form.querySelector('#pu-other-amount') as HTMLInputElement, { target: { value: '30,00' } });
    fireEvent.submit(form);

    expect(await screen.findByText('Outro pagamento demasiado alto fictício.')).toBeTruthy();
    const preview = calls.find((c) => c.path.endsWith('/purchases/preview'))?.body as { amount: string; otherAmount: string };
    expect([Number(preview.amount), Number(preview.otherAmount)]).toEqual([20, 30]);
    expect(purchasesSent(calls)).toHaveLength(0);
  });
});
