// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { BenefitCardsPage } from './BenefitCardsPage';
import { ME, mockApi, renderWithClient } from '../test-utils';
import type { BenefitOverview } from '../lib/benefits';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const overview: BenefitOverview = {
  period: { from: '2026-11-01', to: '2026-11-30' },
  cards: [
    {
      id: 'c1', name: 'Refeição A', currency: 'EUR', country: 'PT', issuerName: 'Emissor Fictício', lastFour: '1234',
      holderPersonId: null, status: 'ACTIVE', notes: null, openingBalance: '0.000000', hasMovements: false,
      balance: '120.000000', expectedTopUp: { amount: '180.000000', day: 5 },
      month: { topUps: '0.000000', spent: '0.000000', topUpDifference: '-180.000000' },
    },
  ],
  totalsByCurrency: [{ currency: 'EUR', balance: '120.000000' }],
  monthByCategory: [],
};

const routes = {
  'GET /benefit-cards': { body: overview },
  'GET /people': { body: [] },
  [`GET /benefit-cards/report?month=${new Date().toISOString().slice(0, 7)}-15`]: {
    body: { period: { from: '', to: '' }, cards: [], topUps: [], byCategory: [], spendingPower: [{ currency: 'EUR', money: '990.000000', benefits: '280.000000', total: '1270.000000' }] },
  },
  'GET /benefit-cards/c1/movements': { body: { movements: [] } },
};

describe('BenefitCardsPage', () => {
  it('shows benefit totals apart from bank money', async () => {
    mockApi(routes);
    renderWithClient(<BenefitCardsPage me={ME} />);

    expect(await screen.findByText('Total em benefícios EUR')).toBeTruthy();
    expect(screen.getByText('Separado do dinheiro no banco')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Refeição A •••• 1234/ })).toBeTruthy();
  });

  it('presents spending power as such, never as net worth', async () => {
    mockApi(routes);
    renderWithClient(<BenefitCardsPage me={ME} />);

    expect(await screen.findByRole('table', { name: 'Poder de compra por moeda' })).toBeTruthy();
    expect(screen.getByText('Não é património líquido:')).toBeTruthy();
  });

  it('sends a top-up with a decimal string and keeps the same idempotency key on retry', async () => {
    let attempts = 0;
    const calls = mockApi({
      ...routes,
      'POST /benefit-cards/c1/top-ups': () =>
        ++attempts === 1 ? { status: 500, body: { title: 'Falha', status: 500 } } : { status: 201, body: { id: 't1' } },
    });
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Registar carregamento' }));
    fireEvent.change(screen.getByLabelText('Valor (EUR)'), { target: { value: '180,50' } });
    const submit = () => fireEvent.submit(screen.getByLabelText('Valor (EUR)').closest('form')!);
    submit();
    await screen.findByRole('alert');
    submit();

    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2));
    const [first, second] = calls.filter((c) => c.method === 'POST').map((c) => c.body as Record<string, string>);
    expect(first!.amount).toBe('180.50');
    expect(first!.idempotencyKey).toMatch(/^[0-9a-f]{32}$/);
    expect(second!.idempotencyKey).toBe(first!.idempotencyKey);
  });
});

describe('BenefitCardsPage for a read-only member (issue #152)', () => {
  it('shows the cards and their movements without any write control', async () => {
    mockApi({
      ...routes,
      'GET /benefit-cards/c1/movements': {
        body: {
          movements: [
            {
              transactionId: 'm1', date: '2026-11-03', kind: 'EXPENSE', status: 'POSTED', description: 'Supermercado Fictício',
              category: 'Alimentação', amount: '-10.000000', balanceAfter: '110.000000', reversalOfId: null,
              reversibleAmount: '10.000000', otherPayments: [],
            },
          ],
        },
      },
    });
    renderWithClient(<BenefitCardsPage me={{ ...ME, readOnly: true }} />, { ...ME, readOnly: true });

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A •••• 1234/ }));
    expect(await screen.findByText(/Supermercado Fictício/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Novo cartão' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Registar compra' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Registar carregamento' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Importar extrato' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Arquivar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Estornar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Anular' })).toBeNull();
  });
});
