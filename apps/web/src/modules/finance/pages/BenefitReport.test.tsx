// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { BenefitReport } from './BenefitReport';
import { currentMonth } from '../../../lib/format';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

// The route matches the exact path, so the month the screen asks for is built the same way.
const monthRoute = (suffix = '') => `GET /finance/benefit-cards/report?month=${currentMonth()}-15${suffix}`;
const EMPTY = { period: { from: '', to: '' }, cards: [], topUps: [], byCategory: [], spendingPower: [] };

afterEach(() => cleanup());

// Synthetic figures: the API calculates them, the screen only shows them.
const report = {
  period: { from: '2026-12-01', to: '2026-12-31' },
  cards: [
    {
      id: 'card-1',
      name: 'Cartão Sintético',
      currency: 'EUR',
      openingBalance: '10.00',
      topUps: '50.00',
      otherIn: '0.00',
      purchases: '20.00',
      reversals: '0.00',
      closingBalance: '40.00',
    },
  ],
  topUps: [
    {
      transactionId: 'tx-1',
      cardName: 'Cartão Sintético',
      date: '2026-12-02',
      amount: '50.00',
      currency: 'EUR',
      description: 'Carga sintética',
    },
  ],
  byCategory: [{ categoryId: 'cat-1', name: 'Categoria Sintética', currency: 'EUR', amount: '20.00' }],
  spendingPower: [{ currency: 'EUR', money: '100.00', benefits: '40.00', total: '140.00' }],
};

describe('BenefitReport', () => {
  it('shows each card’s month movement and closing balance, and the spending power, from the API figures', async () => {
    mockApi({ [monthRoute()]: { body: report } });
    renderWithClient(<BenefitReport me={ME} personId="" />);

    expect(await screen.findByRole('table', { name: 'Movimento de cada cartão no mês' })).toBeTruthy();
    const cardsTable = screen.getByRole('table', { name: 'Movimento de cada cartão no mês' });
    expect(cardsTable.textContent).toContain('Cartão Sintético');
    expect(cardsTable.textContent).toMatch(/40,00/);
    expect(screen.getByRole('table', { name: 'Poder de compra por moeda' }).textContent).toMatch(/140,00/);
    expect(screen.getByRole('table', { name: 'Histórico de carregamentos do mês' }).textContent).toContain('Carga sintética');
    expect(screen.getByRole('table', { name: 'Despesas por categoria' }).textContent).toContain('Categoria Sintética');
  });

  it('says so when no card had movement in the month', async () => {
    mockApi({ [monthRoute()]: { body: EMPTY } });
    renderWithClient(<BenefitReport me={ME} personId="" />);

    expect(await screen.findByText('Sem cartões neste mês.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('asks the API for the report of the chosen month, filtered by person when one is given', async () => {
    const withSpendingPower = { ...EMPTY, spendingPower: report.spendingPower };
    const calls = mockApi({ [monthRoute('&holderPersonId=person-7')]: { body: withSpendingPower } });
    renderWithClient(<BenefitReport me={ME} personId="person-7" />);

    await screen.findByRole('table', { name: 'Poder de compra por moeda' });
    expect(calls.map((c) => `${c.method} ${c.path}`)).toContain(monthRoute('&holderPersonId=person-7'));
    expect(screen.getByText(/Com o filtro por pessoa, as contas partilhadas ficam de fora\./)).toBeTruthy();
  });

  it('asks for the whole household when no person is chosen', async () => {
    const calls = mockApi({ [monthRoute()]: { body: EMPTY } });
    renderWithClient(<BenefitReport me={ME} personId="" />);

    await screen.findByText('Sem cartões neste mês.');
    expect(calls.map((c) => `${c.method} ${c.path}`)).toContain(monthRoute());
    expect(calls.some((c) => c.path.includes('holderPersonId'))).toBe(false);
  });
});
