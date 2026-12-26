// @vitest-environment jsdom
// QA-001 UI-002, UI-027, UI-028: what the screens read, prefill, send and show.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { AccountsPage } from './AccountsPage';
import { UtilitiesPage } from './UtilitiesPage';
import { RecurringPage } from './RecurringPage';
import { BillSettlement } from './BillSettlement';
import { BenefitCardsPage } from './BenefitCardsPage';
import { EventForm } from './CalendarEventForm';
import { formatMoney } from '../../../lib/format';
import type { Account } from '../../../lib/api';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const submit = (button: string) => fireEvent.submit(screen.getByRole('button', { name: button }).closest('form')!);
const sent = async (calls: ReturnType<typeof mockApi>, key: string) => {
  const [method, path] = key.split(' ');
  await waitFor(() => expect(calls.some((c) => c.method === method && c.path === path)).toBe(true));
  return calls.find((c) => c.method === method && c.path === path)!.body as Record<string, unknown>;
};

describe('UI-002: «1.234» is one thousand two hundred and thirty-four', () => {
  it('on a bill: total, consumption and readings', async () => {
    const calls = mockApi({
      'GET /finance/providers': {
        body: [{ id: 'p1', name: 'Fornecedor Ficticio', serviceType: 'electricity', country: 'PT', isActive: true }],
      },
      'GET /finance/bills/history/p1': { body: [] },
      'GET /finance/contracts': { body: [] },
      'POST /finance/bills': { status: 201, body: {} },
    });
    renderWithClient(<UtilitiesPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Registar fatura' }));
    type('Início do período', '2026-10-01');
    type('Fim do período', '2026-10-31');
    type('Total', '1.234');
    type('Consumo (opcional)', '2.500');
    type('Leitura anterior', '10 000,5');
    type('Leitura atual', '12.500,5');
    submit('Registar fatura');
    expect(await sent(calls, 'POST /finance/bills')).toMatchObject({
      totalAmount: '1234',
      consumption: '2500',
      previousReading: '10000.5',
      currentReading: '12500.5',
    });
  });

  it('on a recurrence', async () => {
    const calls = mockApi({
      'GET /finance/recurring': { body: [] },
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/contracts': { body: [] },
      'GET /people': { body: [] },
      'POST /finance/recurring': { status: 201, body: {} },
    });
    renderWithClient(<RecurringPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nova recorrência' }));
    type('Nome', 'Renda Ficticia');
    type('Valor esperado (EUR)', '1.234');
    submit('Criar recorrência');
    expect(await sent(calls, 'POST /finance/recurring')).toMatchObject({ expectedAmount: '1234' });
  });

  it('when settling money returned on a bill: the dialog says what is sent', async () => {
    const calls = mockApi({
      'GET /finance/bills/b1/settlement': { body: { billId: 'b1', currency: 'EUR', pending: '2000.000000', adjustments: [] } },
      'POST /finance/bills/b1/adjustments': { status: 201, body: {} },
    });
    renderWithClient(<BillSettlement billId="b1" locale="pt-PT" writable />);
    await screen.findByLabelText('Valor a regularizar (EUR)');
    expect(input('Valor a regularizar (EUR)').value).toBe('2000,00');
    type('Valor a regularizar (EUR)', '1.234');
    fireEvent.click(screen.getByRole('button', { name: 'O fornecedor reduziu a fatura' }));
    expect(screen.getByRole('dialog').textContent).toContain(formatMoney('1234', 'EUR'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(await sent(calls, 'POST /finance/bills/b1/adjustments')).toMatchObject({ amount: '1234' });
  });

  it('refuses more decimals than the currency has, without rounding', async () => {
    mockApi({
      'GET /finance/bills/b1/settlement': { body: { billId: 'b1', currency: 'EUR', pending: '5.000000', adjustments: [] } },
    });
    renderWithClient(<BillSettlement billId="b1" locale="pt-PT" writable />);
    await screen.findByLabelText('Valor a regularizar (EUR)');
    type('Valor a regularizar (EUR)', '1,234');
    expect(input('Valor a regularizar (EUR)').validity.valid).toBe(false);
    expect(input('Valor a regularizar (EUR)').value).toBe('1,234');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'O fornecedor reduziu a fatura' }).disabled).toBe(true);
  });
});

describe('UI-027: editing without movements', () => {
  const account: Account = {
    id: 'a1',
    name: 'Conta Ficticia',
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    country: 'PT',
    institutionName: null,
    balance: '1000.000000',
    openingBalance: '1000.000000',
    hasMovements: false,
    status: 'ACTIVE',
  };

  it('an account saves without retyping the opening balance, and does not resend it', async () => {
    const calls = mockApi({
      'GET /finance/accounts': { body: [account] },
      'GET /people': { body: [] },
      'PATCH /finance/accounts/a1': { body: {} },
    });
    renderWithClient(<AccountsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    expect(input('Saldo inicial').value).toBe('1000,00');
    expect(input('Saldo inicial').validity.valid).toBe(true);
    type('Nome', 'Conta Renomeada');
    submit('Guardar');
    const body = await sent(calls, 'PATCH /finance/accounts/a1');
    expect(body).toMatchObject({ name: 'Conta Renomeada' });
    expect(body).not.toHaveProperty('openingBalance');
  });

  it('a stored sub-cent balance does not block the other fields and is not rewritten', async () => {
    const calls = mockApi({
      'GET /finance/accounts': { body: [{ ...account, openingBalance: '1000.005000' }] },
      'GET /people': { body: [] },
      'PATCH /finance/accounts/a1': { body: {} },
    });
    renderWithClient(<AccountsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    expect(input('Saldo inicial').value).toBe('1000,005');
    expect(input('Saldo inicial').validity.valid).toBe(true);
    submit('Guardar');
    expect(await sent(calls, 'PATCH /finance/accounts/a1')).not.toHaveProperty('openingBalance');
  });

  it('a meal card saves without retyping the opening balance', async () => {
    const card = {
      id: 'm1',
      name: 'Refeição Ficticia',
      currency: 'EUR',
      country: 'PT',
      issuerName: null,
      lastFour: null,
      holderPersonId: null,
      status: 'ACTIVE',
      balance: '50.000000',
      openingBalance: '50.000000',
      hasMovements: false,
      expectedTopUp: null,
      month: { topUps: '0.000000', spent: '0.000000', topUpDifference: null },
      validity: { withoutValidity: '0', scheduled: [], expiringSoon: [], expired: '0', alert: false },
      validityAlertDays: 30,
    };
    const calls = mockApi({
      'GET /finance/benefit-cards': { body: { cards: [card], totalsByCurrency: [], monthByCategory: [] } },
      'GET /people': { body: [] },
      'GET /finance/benefit-cards/m1/movements': { body: { movements: [] } },
      'PATCH /finance/benefit-cards/m1': { body: {} },
    });
    renderWithClient(<BenefitCardsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Refeição Ficticia' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    expect(input('Saldo inicial').value).toBe('50,00');
    expect(input('Saldo inicial').validity.valid).toBe(true);
    type('Nome', 'Refeição Renomeada');
    submit('Guardar');
    const body = await sent(calls, 'PATCH /finance/benefit-cards/m1');
    expect(body).toMatchObject({ name: 'Refeição Renomeada' });
    expect(body).not.toHaveProperty('openingBalance');
  });
});

describe('a calendar series is not ended with an amount that cannot be read', () => {
  it('disables the button and sends nothing', async () => {
    const calls = mockApi({
      'GET /finance/calendar/events/ev1': {
        body: {
          id: 'ev1',
          title: 'Série Fictícia',
          kind: 'OTHER',
          description: null,
          startDate: '2026-01-10',
          frequency: 'MONTHLY',
          endDate: null,
          amount: '10.000000',
          currency: 'EUR',
          amountIsEstimate: true,
          personId: null,
        },
      },
      'GET /people': { body: [] },
    });
    renderWithClient(<EventForm me={ME} eventId="ev1" onDone={() => {}} />);
    await screen.findByLabelText('Valor (opcional)');
    const end = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Terminar a série' });
    expect(end().disabled).toBe(false);
    type('Valor (opcional)', '1,234');
    expect(end().disabled).toBe(true);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });
});

describe('a historical sub-cent residue can be reversed from the screen', () => {
  it('shows the limit as the field takes it, and accepts exactly it', async () => {
    const card = {
      id: 'm1',
      name: 'Refeição Ficticia',
      currency: 'EUR',
      country: 'PT',
      issuerName: null,
      lastFour: null,
      holderPersonId: null,
      status: 'ACTIVE',
      balance: '40.000000',
      openingBalance: '50.000000',
      hasMovements: true,
      expectedTopUp: null,
      month: { topUps: '0.000000', spent: '0.000000', topUpDifference: null },
      validity: { withoutValidity: '0', scheduled: [], expiringSoon: [], expired: '0', alert: false },
      validityAlertDays: 30,
    };
    const purchase = {
      transactionId: 't1',
      date: '2026-11-01',
      kind: 'EXPENSE',
      status: 'CLEARED',
      description: 'Compra Ficticia',
      category: 'Despesa',
      amount: '-4.005000',
      balanceAfter: '40.000000',
      reversalOfId: null,
      reversibleAmount: '4.005000',
      otherPayments: [],
    };
    const calls = mockApi({
      'GET /finance/benefit-cards': { body: { cards: [card], totalsByCurrency: [], monthByCategory: [] } },
      'GET /people': { body: [] },
      'GET /finance/benefit-cards/m1/movements': { body: { movements: [purchase] } },
      'POST /finance/benefit-cards/m1/purchases/t1/reversals': { status: 201, body: {} },
    });
    renderWithClient(<BenefitCardsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Refeição Ficticia' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Estornar/ }));
    expect(document.body.textContent).toContain('Máximo: 4,005 EUR');
    type('Valor (EUR)', '4,006');
    expect(input('Valor (EUR)').validity.valid).toBe(false);
    type('Valor (EUR)', '4,005');
    expect(input('Valor (EUR)').validity.valid).toBe(true);
    submit('Registar estorno');
    expect(await sent(calls, 'POST /finance/benefit-cards/m1/purchases/t1/reversals')).toMatchObject({ amount: '4.005' });
  });
});

describe('UI-028: money is formatted from the exact decimal text', () => {
  const digits = (s: string) => s.replace(/[^0-9,-]/g, '');
  it.each([
    ['99999999999999.990000', '99999999999999,99'],
    ['90071992547409.930000', '90071992547409,93'],
    ['-99999999999999.990000', '-99999999999999,99'],
  ])('%s', (stored, expected) => {
    expect(digits(formatMoney(stored, 'EUR')).replace('−', '-')).toBe(expected);
  });
});
