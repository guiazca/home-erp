// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { BenefitCardsPage } from './BenefitCardsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { BenefitMovement, BenefitOverview } from '../../../lib/benefits';

// Keyboard users open these forms from a button: focus must move into the form, and back to the
// button when the form closes (UI-013).
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const overview: BenefitOverview = {
  period: { from: '2026-11-01', to: '2026-11-30' },
  cards: [
    {
      id: 'c1',
      name: 'Refeição A',
      currency: 'EUR',
      country: 'PT',
      issuerName: 'Emissor Fictício',
      lastFour: '1234',
      holderPersonId: null,
      status: 'ACTIVE',
      notes: null,
      openingBalance: '0.000000',
      hasMovements: false,
      balance: '120.000000',
      expectedTopUp: { amount: '180.000000', day: 5 },
      month: { topUps: '0.000000', spent: '0.000000', topUpDifference: '-180.000000' },
      validity: { withoutValidity: '0', scheduled: [], expiringSoon: [], expired: '0', alert: false },
      validityAlertDays: 30,
    },
  ],
  totalsByCurrency: [{ currency: 'EUR', balance: '120.000000' }],
  monthByCategory: [],
};

function renderPage(movements: BenefitMovement[] = []) {
  mockApi({
    'GET /finance/benefit-cards': { body: overview },
    'GET /people': { body: [] },
    'GET /finance/categories/flat': { body: [] },
    'GET /finance/accounts': { body: [] },
    [`GET /finance/benefit-cards/report?month=${new Date().toISOString().slice(0, 7)}-15`]: {
      body: {
        period: { from: '', to: '' },
        cards: [],
        topUps: [],
        byCategory: [],
        spendingPower: [],
      },
    },
    'GET /finance/benefit-cards/c1/movements': { body: { movements } },
    'GET /finance/benefit-cards/c1/top-up-matches': { body: { cardId: 'c1', currency: 'EUR', matches: [] } },
  });
  return renderWithClient(<BenefitCardsPage me={ME} />);
}

/** Opens the detail of «Refeição A», where the purchase, top-up and edit forms are opened. */
async function openDetail() {
  fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
  await screen.findByRole('button', { name: 'Registar compra' });
}

describe('benefit card forms take the focus when opened (UI-013)', () => {
  it('moves the focus to the form title after «Novo cartão»', async () => {
    renderPage();
    const trigger = await screen.findByRole('button', { name: 'Novo cartão' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Novo cartão alimentação', level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('moves the focus to the form title after «Registar compra»', async () => {
    renderPage();
    await openDetail();
    const trigger = screen.getByRole('button', { name: 'Registar compra' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Compra', level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('moves the focus to the form title after «Registar carregamento»', async () => {
    renderPage();
    await openDetail();
    const trigger = screen.getByRole('button', { name: 'Registar carregamento' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Carregamento confirmado', level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('moves the focus to the form title after «Editar» on the card', async () => {
    renderPage();
    await openDetail();
    const trigger = screen.getByRole('button', { name: 'Editar' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Editar cartão', level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('moves the focus to the import form title after «Importar extrato»', async () => {
    renderPage();
    await openDetail();
    const trigger = screen.getByRole('button', { name: 'Importar extrato' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Importar extrato para «Refeição A»', level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('moves the focus back to «Registar compra» when the purchase is cancelled', async () => {
    renderPage();
    await openDetail();
    const trigger = screen.getByRole('button', { name: 'Registar compra' });
    trigger.focus();
    fireEvent.click(trigger);
    await screen.findByRole('heading', { name: 'Compra', level: 2 });
    const cancel = screen.getByRole('button', { name: 'Cancelar' });
    cancel.focus();
    fireEvent.click(cancel);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Registar compra' })));
  });

  it('moves the focus to the reversal title after «Estornar», and back to it when cancelled', async () => {
    const purchase: BenefitMovement = {
      transactionId: 't1',
      date: '2026-11-10',
      kind: 'EXPENSE',
      status: 'CLEARED',
      description: 'Almoço',
      category: 'Alimentação',
      amount: '-20.000000',
      balanceAfter: '100.000000',
      reversalOfId: null,
      reversibleAmount: '20.000000',
      otherPayments: [],
    };
    renderPage([purchase]);
    await openDetail();
    const trigger = await screen.findByRole('button', { name: /^Estornar/ });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Estorno de «Almoço»', level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    const cancel = screen.getByRole('button', { name: 'Cancelar' });
    cancel.focus();
    fireEvent.click(cancel);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Estornar/ })));
  });
});
