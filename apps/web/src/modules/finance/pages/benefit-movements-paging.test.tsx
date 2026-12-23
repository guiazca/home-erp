// @vitest-environment jsdom
/**
 * O histórico de um cartão alimentação mostra 50 movimentos e "Mostrar mais"
 * revela os seguintes. A API continua a devolver tudo: a importação precisa da
 * lista completa para escolher as compras a estornar.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { BenefitCardsPage } from './BenefitCardsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { BenefitMovement, BenefitOverview } from '../../../lib/benefits';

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
      hasMovements: true,
      balance: '0.000000',
      expectedTopUp: null,
      month: { topUps: '0.000000', spent: '0.000000', topUpDifference: '0.000000' },
      validity: { withoutValidity: '0', scheduled: [], expiringSoon: [], expired: '0', alert: false },
      validityAlertDays: 30,
    },
  ],
  totalsByCurrency: [{ currency: 'EUR', balance: '0.000000' }],
  monthByCategory: [],
};

const movement = (i: number): BenefitMovement =>
  ({
    transactionId: `t${i}`,
    date: '2026-11-01',
    kind: 'EXPENSE',
    status: 'POSTED',
    provenance: 'MANUAL',
    description: `Compra ficticia ${i}`,
    category: null,
    amount: '-1.000000',
    balanceAfter: '0.000000',
    reversalOfId: null,
    reversibleAmount: '0.000000',
    otherPayments: [],
  }) as unknown as BenefitMovement;

const movements = Array.from({ length: 120 }, (_, i) => movement(i));

describe('Cartão alimentação — histórico paginado no ecrã', () => {
  it('mostra 50 movimentos e "Mostrar mais" revela os seguintes até ao fim', async () => {
    mockApi({
      'GET /finance/benefit-cards': { body: overview },
      'GET /people': { body: [] },
      'GET /finance/benefit-cards/c1/movements': { body: { cardId: 'c1', currency: 'EUR', movements } },
      'GET /finance/benefit-cards/c1/top-up-matches': { body: { cardId: 'c1', currency: 'EUR', matches: [] } },
    });
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    const table = (await screen.findByText('Compra ficticia 0')).closest('table')!;
    const dataRows = () => within(table).getAllByRole('row').length - 1; // menos o cabeçalho

    expect(dataRows()).toBe(50);
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar mais' }));
    expect(dataRows()).toBe(100);
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar mais' }));
    expect(dataRows()).toBe(120);
    expect(screen.queryByRole('button', { name: 'Mostrar mais' })).toBeNull();
  });
});
