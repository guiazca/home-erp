// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { BenefitCardsPage } from './BenefitCardsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { BenefitOverview } from '../../../lib/benefits';
import type { Me } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READER: Me = { ...ME, role: 'VIEWER', readOnly: true };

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
      expectedTopUp: null,
      month: { topUps: '0.000000', spent: '0.000000', topUpDifference: '0.000000' },
      validity: { withoutValidity: '0', scheduled: [], expiringSoon: [], expired: '0', alert: false },
      validityAlertDays: 30,
    },
  ],
  totalsByCurrency: [{ currency: 'EUR', balance: '120.000000' }],
  monthByCategory: [],
};

const open = (me: Me) => {
  mockApi({
    'GET /finance/benefit-cards': { body: overview },
    'GET /people': { body: [] },
    [`GET /finance/benefit-cards/report?month=${new Date().toISOString().slice(0, 7)}-15`]: {
      body: { period: { from: '', to: '' }, cards: [], topUps: [], byCategory: [], spendingPower: [] },
    },
    'GET /finance/benefit-cards/c1/movements': { body: { movements: [] } },
    'GET /finance/benefit-cards/c1/top-up-matches': { body: { cardId: 'c1', currency: 'EUR', matches: [] } },
  });
  renderWithClient(<BenefitCardsPage me={me} />);
};

describe('benefit cards screen for a read-only member (UI-RO-01, #152)', () => {
  it('shows the cards and their detail but no create, load, import, edit or archive actions', async () => {
    open(READER);
    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    expect(await screen.findByRole('region', { name: 'Detalhe de Refeição A' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Novo cartão' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Registar compra' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Registar carregamento' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Importar extrato' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Arquivar' })).toBeNull();
  });

  it('a member with write access still sees the actions', async () => {
    open(ME);
    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    expect(await screen.findByRole('region', { name: 'Detalhe de Refeição A' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Novo cartão' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Registar compra' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Arquivar' })).toBeTruthy();
  });
});
