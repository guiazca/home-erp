// @vitest-environment jsdom
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { AccountsPage } from './AccountsPage';
import { CardsPage } from './CardsPage';
import { RatesPage } from './RatesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
});

/** A failed read must never be presented as «there is nothing» (UI-004). Synthetic data only. */
const FAILED = { status: 500, body: { title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' } };
const WITHOUT_TEXT = { status: 500, body: {} };
const empty = { body: [] };

const render = (page: ReactElement) => renderWithClient(page);

const alertsText = () =>
  screen
    .getAllByRole('alert')
    .map((a) => a.textContent)
    .join(' ');

const CARD = {
  id: 'c1',
  name: 'Cartão Sintético',
  lastFour: '0000',
  currency: 'EUR',
  holderPersonId: null,
  institutionName: null,
  paymentAccount: null,
  creditLimit: null,
  currentDebt: '0.00',
  creditBalance: '0.00',
  accountId: 'a-card',
  availableLimit: null,
  closingDay: 25,
  dueDay: 8,
  status: 'ACTIVE',
};

describe('failed reads on accounts, cards and rates (UI-004)', () => {
  it('accounts: a failed list is an error, not «Ainda não há contas»', async () => {
    mockApi({ 'GET /finance/accounts': FAILED, 'GET /people': empty });
    render(<AccountsPage me={ME} />);
    await waitFor(() => expect(alertsText()).toContain('Falha fictícia do servidor.'));
    expect(screen.queryByText('Ainda não há contas.')).toBeNull();
  });

  it('accounts: an error without title or detail still says that the request failed', async () => {
    mockApi({ 'GET /finance/accounts': WITHOUT_TEXT, 'GET /people': empty });
    render(<AccountsPage me={ME} />);
    await waitFor(() => expect(alertsText()).toContain('HTTP 500'));
    expect(screen.queryByText('Ainda não há contas.')).toBeNull();
  });

  it('accounts: a failed people list is said in the new-account form, not silently empty', async () => {
    mockApi({ 'GET /finance/accounts': empty, 'GET /people': FAILED });
    render(<AccountsPage me={ME} />);
    await screen.findByText('Ainda não há contas.');
    fireEvent.click(screen.getByRole('button', { name: 'Nova conta' }));
    await waitFor(() => expect(alertsText()).toContain('Falha fictícia do servidor.'));
  });

  it('cards: a failed list is an error, not «Ainda não há cartões»', async () => {
    mockApi({ 'GET /finance/cards': FAILED, 'GET /finance/accounts': empty });
    render(<CardsPage me={ME} />);
    await waitFor(() => expect(alertsText()).toContain('Falha fictícia do servidor.'));
    expect(screen.queryByText('Ainda não há cartões.')).toBeNull();
  });

  it('cards: a failed statements list is an error, not «Sem faturas»', async () => {
    mockApi({ 'GET /finance/cards': { body: [CARD] }, 'GET /finance/accounts': empty, 'GET /finance/cards/c1/statements': FAILED });
    render(<CardsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver faturas' }));
    await waitFor(() => expect(alertsText()).toContain('Falha fictícia do servidor.'));
    expect(screen.queryByText(/Sem faturas\./)).toBeNull();
  });

  it('rates: a failed list is an error, not «Ainda não há taxas registadas»', async () => {
    mockApi({ 'GET /finance/exchange-rates': FAILED });
    render(<RatesPage me={ME} />);
    await waitFor(() => expect(alertsText()).toContain('Falha fictícia do servidor.'));
    expect(screen.queryByText('Ainda não há taxas registadas.')).toBeNull();
  });
});
