// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { BenefitCardsPage } from './BenefitCardsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { Category } from '../../../lib/api';
import type { BenefitOverview } from '../../../lib/benefits';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const card: BenefitOverview['cards'][number] = {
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
};

const overview: BenefitOverview = {
  period: { from: '2026-11-01', to: '2026-11-30' },
  cards: [card],
  totalsByCurrency: [],
  monthByCategory: [],
};

// The form labels each option with the category path, so a top-level path is its name.
const category = (over: Partial<Category> & { name: string }): Category => ({
  id: 'x',
  type: 'EXPENSE',
  parentId: 'pai',
  path: over.name,
  ...over,
});

const routes = (categories: Category[]) => ({
  'GET /finance/benefit-cards': { body: overview },
  'GET /people': { body: [] },
  'GET /finance/categories/flat': { body: categories },
  'GET /finance/accounts': { body: [] },
  'GET /finance/benefit-cards/c1/movements': { body: { movements: [] } },
  'GET /finance/benefit-cards/c1/top-up-matches': { body: { cardId: 'c1', currency: 'EUR', matches: [] } },
});

describe('purchase form: only spending sub-categories can be chosen', () => {
  it('offers an expense sub-category, but not a top-level expense group or an income sub-category', async () => {
    mockApi(
      routes([
        category({ id: 'top', name: 'Grupo Despesa Fictício', parentId: null }),
        category({ id: 'sub', name: 'Subcategoria Despesa Fictícia', parentId: 'top' }),
        category({ id: 'inc', name: 'Subcategoria Receita Fictícia', type: 'INCOME', parentId: 'top' }),
      ]),
    );
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Registar compra' }));

    expect(await screen.findByRole('option', { name: 'Subcategoria Despesa Fictícia' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Grupo Despesa Fictício' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Subcategoria Receita Fictícia' })).toBeNull();
  });
});

describe('purchase form: no overdraw warning until a purchase is submitted', () => {
  it('opens without a confirmation dialog', async () => {
    mockApi(routes([]));
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Registar compra' }));

    expect(await screen.findByLabelText(/Total da compra/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('card form: an empty country is omitted, a typed one is sent', () => {
  const create = async (country: string) => {
    const calls = mockApi({ ...routes([]), 'POST /finance/benefit-cards': { status: 201, body: { id: 'c2' } } });
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Novo cartão' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Refeição B' } });
    fireEvent.change(screen.getByLabelText(/Saldo inicial/), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText(/País/), { target: { value: country } });
    fireEvent.submit(screen.getByLabelText('Nome').closest('form')!);

    await waitFor(() => expect(calls.filter((c) => c.method === 'POST' && c.path === '/finance/benefit-cards')).toHaveLength(1));
    return calls.find((c) => c.method === 'POST' && c.path === '/finance/benefit-cards')!.body as Record<string, unknown>;
  };

  it('omits the country key when the field is left empty', async () => {
    const body = await create('');
    expect(body).not.toHaveProperty('country');
  });

  it('sends the country the user typed', async () => {
    const body = await create('ES');
    expect(body).toMatchObject({ country: 'ES' });
  });
});
