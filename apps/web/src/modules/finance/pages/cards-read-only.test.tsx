// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { CardsPage } from './CardsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { Account, CardSummary, Me } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READER: Me = { ...ME, role: 'VIEWER', readOnly: true };

const accounts: Account[] = [
  {
    id: 'acc-bank',
    name: 'Conta Corrente',
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    country: 'PT',
    institutionName: null,
    balance: '0.000000',
    status: 'ACTIVE',
  },
];

const card: CardSummary = {
  id: 'c1',
  name: 'Visa Fictícia',
  lastFour: '4242',
  currency: 'EUR',
  holderPersonId: null,
  institutionName: null,
  paymentAccount: { id: 'acc-bank', name: 'Conta Corrente' },
  creditLimit: null,
  currentDebt: '200.000000',
  creditBalance: '0.000000',
  accountId: 'card-acc',
  availableLimit: null,
  closingDay: 25,
  dueDay: 8,
  status: 'ACTIVE',
};

const statement = {
  id: 's1',
  periodStart: '2026-10-26',
  periodEnd: '2026-11-25',
  closingDate: '2026-11-25',
  dueDate: '2026-12-08',
  totalAmount: '300.000000',
  paidAmount: '100.000000',
  creditBroughtForward: '0.000000',
  creditApplied: '0.000000',
  creditCarriedForward: '0.000000',
  outstanding: '200.000000',
  currency: 'EUR',
  status: 'PARTIALLY_PAID',
};

const unassigned = {
  items: [{ id: 'm1', date: '2026-11-20', description: 'Compra fictícia', amount: '12.000000', kind: 'EXPENSE' }],
  nextCursor: null,
};

const people = [{ id: 'p1', displayName: 'Pessoa Fictícia', relationship: null, isActive: true, hasLogin: false, isMe: true, role: null }];

const open = (me: Me) => {
  mockApi({
    'GET /finance/cards': { body: [card] },
    'GET /finance/accounts': { body: accounts },
    'GET /people': { body: people },
    'GET /finance/cards/c1/statements': { body: [statement] },
    'GET /finance/cards/c1/unassigned-movements': { body: unassigned },
  });
  renderWithClient(<CardsPage me={me} />);
};

describe('cards screen for a read-only member (UI-RO-01, #152)', () => {
  it('shows the card and its debt but no write actions', async () => {
    open(READER);
    await screen.findByText('Visa Fictícia');
    expect(screen.queryByRole('button', { name: 'Novo cartão' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pagar cartão' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Registar devolução' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Arquivar|Reativar)$/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Ver faturas' })).toBeTruthy();
  });

  it('inside the statements, no «Pagar» button; unassigned movements stay listed without «Rever e associar»', async () => {
    open(READER);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver faturas' }));
    expect(await screen.findByText('Parcialmente paga')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pagar' })).toBeNull();

    expect(await screen.findByText(/Compra fictícia/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Rever e associar' })).toBeNull();
  });

  it('a member with write access still sees the actions', async () => {
    open(ME);
    await screen.findByText('Visa Fictícia');
    expect(screen.getByRole('button', { name: 'Novo cartão' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pagar cartão' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Registar devolução' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Arquivar' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Ver faturas' }));
    expect(await screen.findByRole('button', { name: 'Pagar' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Rever e associar' })).toBeTruthy();
  });
});
