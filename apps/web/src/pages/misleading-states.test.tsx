// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TransactionsPage } from './TransactionsPage';
import { CardPaymentForm } from './CardPaymentForm';
import type { CardSummary } from '../lib/api';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const empty = { body: { items: [], nextCursor: null } };

const openTransactions = () => {
  mockApi({
    'GET /accounts': { body: [] },
    'GET /categories/flat': { body: [] },
    'GET /cards': { body: [] },
    'GET /transactions?limit=100': empty,
    'GET /transactions?limit=100&search=zzz': empty,
    'GET /transactions?limit=100&kind=INCOME': empty,
  });
  renderWithClient(
    <MemoryRouter>
      <TransactionsPage me={ME} />
    </MemoryRouter>,
  );
};

describe('an empty transaction list (UI-021)', () => {
  it('invites to record the first one only when nothing is being filtered', async () => {
    openTransactions();
    expect(await screen.findByText(/Registe a primeira/)).toBeTruthy();
  });

  it.each([
    ['Pesquisar', 'zzz'],
    ['Tipo', 'INCOME'],
  ])('says nothing matches when «%s» is in use', async (label, value) => {
    openTransactions();
    await screen.findByText(/Registe a primeira/);
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
    expect(await screen.findByText('Nenhuma transação corresponde à pesquisa ou ao filtro.')).toBeTruthy();
    expect(screen.queryByText(/Registe a primeira/)).toBeNull();
  });
});

const card = { id: 'c1', name: 'Cartão fictício', currency: 'EUR' } as CardSummary;
const NOTHING_OWED = 'Nada em dívida: pagamento antecipado';

const openPayment = () =>
  renderWithClient(<CardPaymentForm card={card} accounts={[]} locale="pt-PT" onDone={() => undefined} />);

describe('the statements of the card payment form (UI-021)', () => {
  it('does not say nothing is owed while they are still loading', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
    openPayment();
    expect(screen.queryByRole('option', { name: NOTHING_OWED })).toBeNull();
    expect(screen.getByRole('option', { name: 'A carregar faturas…' })).toBeTruthy();
  });

  it('does not say nothing is owed when they could not be read', async () => {
    mockApi({ 'GET /cards/c1/statements': { status: 500, body: { title: 'Erro fictício', status: 500 } } });
    openPayment();
    expect(await screen.findByRole('option', { name: 'Faturas por carregar' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Erro fictício');
    expect(screen.queryByRole('option', { name: NOTHING_OWED })).toBeNull();
  });

  it('says so once the server answers that nothing is owed', async () => {
    mockApi({ 'GET /cards/c1/statements': { body: [] } });
    openPayment();
    expect(await screen.findByRole('option', { name: NOTHING_OWED })).toBeTruthy();
  });
});
