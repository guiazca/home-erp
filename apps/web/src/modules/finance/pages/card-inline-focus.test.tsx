// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { CardsPage } from './CardsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { Account, CardSummary } from '../../../lib/api';

// Keyboard users open an inline form from its trigger: focus must move into the form.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const bank: Account = {
  id: 'acc-bank',
  name: 'Conta Corrente',
  kind: 'ASSET',
  type: 'CHECKING',
  currency: 'EUR',
  country: 'PT',
  institutionName: null,
  balance: '0.000000',
  status: 'ACTIVE',
};

const card: CardSummary = {
  id: 'c1',
  name: 'Visa Fictício',
  lastFour: '4242',
  currency: 'EUR',
  holderPersonId: null,
  institutionName: null,
  paymentAccount: { id: 'acc-bank', name: 'Conta Corrente' },
  creditLimit: null,
  currentDebt: '0.000000',
  creditBalance: '0.000000',
  accountId: 'card-acc',
  availableLimit: null,
  closingDay: 25,
  dueDay: 8,
  status: 'ACTIVE',
};

function renderWithCard() {
  mockApi({
    'GET /finance/cards': { body: [card] },
    'GET /finance/accounts': { body: [bank] },
    'GET /people': {
      body: [{ id: 'p1', displayName: 'Pessoa Fictícia', relationship: null, isActive: true, hasLogin: false, isMe: true, role: null }],
    },
    'GET /finance/cards/c1/statements': { body: [] },
    'GET /finance/transactions': { body: { items: [], nextCursor: null } },
    'GET /finance/categories/flat': { body: [] },
  });
  return renderWithClient(<CardsPage me={ME} />);
}

describe('inline card forms take the focus when opened (UI-013)', () => {
  it('moves the focus to the payment form when «Pagar cartão» opens it', async () => {
    renderWithCard();
    const trigger = await screen.findByRole('button', { name: 'Pagar cartão' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Pagar o cartão Visa Fictício' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('moves the focus to the refund form when «Registar devolução» opens it', async () => {
    renderWithCard();
    const trigger = await screen.findByRole('button', { name: 'Registar devolução' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Registar devolução' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('moves the focus to the first field when «Editar» opens the card form', async () => {
    renderWithCard();
    const trigger = await screen.findByRole('button', { name: 'Editar' });
    trigger.focus();
    fireEvent.click(trigger);
    const name = await screen.findByLabelText('Nome');
    await waitFor(() => expect(document.activeElement).toBe(name));
  });

  it('returns the focus to «Pagar cartão» when the payment form is cancelled', async () => {
    renderWithCard();
    const trigger = await screen.findByRole('button', { name: 'Pagar cartão' });
    trigger.focus();
    fireEvent.click(trigger);
    await screen.findByRole('heading', { name: 'Pagar o cartão Visa Fictício' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});
