// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ContractsPage } from './ContractsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const provider = {
  id: 'p1',
  name: 'Telecom Ficticia',
  serviceType: null,
  country: null,
  notes: null,
  isActive: true,
  contractCount: 1,
  billCount: 1,
};

const contract = {
  id: 'c1',
  name: 'Internet',
  provider: { id: 'p1', name: 'Telecom Ficticia', serviceType: null },
  category: null,
  priceType: 'FIXED',
  customerRef: null,
  contractedAmount: '39.900000',
  discountAmount: null,
  toleranceAmount: '0.000000',
  expectedToday: '39.900000',
  currency: 'EUR',
  frequency: 'MONTHLY',
  startDate: '2026-01-01',
  endDate: null,
  lockInUntil: null,
  noticePeriodDays: null,
  autoRenew: false,
  documentUrl: null,
  promoEndsOn: null,
  isActive: true,
  billCount: 1,
};

const routes = (over: Record<string, unknown> = {}) => ({
  'GET /finance/contracts': { body: [contract] },
  'GET /finance/providers': { body: [provider] },
  'GET /finance/categories/flat': { body: [] },
  'GET /people': { body: [] },
  'GET /finance/contracts/c1/history': { body: { items: [], nextCursor: null } },
  'GET /finance/contracts/c1/bills': { body: { items: [], nextCursor: null } },
  'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200': { body: { items: [], nextCursor: null } },
  ...over,
});

const patchBody = (calls: { method: string; path: string; body: unknown }[]) =>
  calls.find((c) => c.method === 'PATCH' && c.path === '/finance/contracts/c1')!.body as Record<string, unknown>;

describe('ContractsPage: a past price change needs the user to confirm it', () => {
  it('does not send the past confirmation unless the box is ticked', async () => {
    const calls = mockApi({ ...routes(), 'PATCH /finance/contracts/c1': { status: 204 } });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Natureza'), { target: { value: 'VARIABLE' } });
    fireEvent.change(screen.getByLabelText('Novo preço válido a partir de'), { target: { value: '2026-01-01' } });

    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: /Confirmo que este preço/ });
    expect(box.checked).toBe(false);
    fireEvent.submit(screen.getByLabelText('Nome do contrato').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/finance/contracts/c1')).toBe(true));
    expect(patchBody(calls)).toMatchObject({ priceEffectiveFrom: '2026-01-01' });
    expect(patchBody(calls).confirmPastPrice).toBeUndefined();
  });

  it('sends the past confirmation once the user ticks the box', async () => {
    const calls = mockApi({ ...routes(), 'PATCH /finance/contracts/c1': { status: 204 } });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Natureza'), { target: { value: 'VARIABLE' } });
    fireEvent.change(screen.getByLabelText('Novo preço válido a partir de'), { target: { value: '2026-01-01' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Confirmo que este preço/ }));
    fireEvent.submit(screen.getByLabelText('Nome do contrato').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/finance/contracts/c1')).toBe(true));
    expect(patchBody(calls)).toMatchObject({ confirmPastPrice: true });
  });
});

describe('ContractsPage: an empty promotion end is cleared, not sent as an empty string', () => {
  it('sends promoEndsOn as null when the field is left empty on edit', async () => {
    const calls = mockApi({ ...routes(), 'PATCH /finance/contracts/c1': { status: 204 } });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.submit(screen.getByLabelText('Nome do contrato').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/finance/contracts/c1')).toBe(true));
    expect(patchBody(calls).promoEndsOn).toBeNull();
  });
});

describe('ContractsPage: the debit picker pages through the list', () => {
  it('offers the next page, and no first-page button, on the first page of several', async () => {
    mockApi({
      ...routes(),
      'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200': {
        body: {
          items: [{ id: 't1', date: '2026-10-20', description: 'Débito Fictício', amount: '49.900000', currency: 'EUR' }],
          nextCursor: 'n2',
        },
      },
    });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Conferir cobranças' }));
    await screen.findByRole('option', { name: /Débito Fictício/ });

    expect(screen.getByRole('button', { name: 'Próxima página →' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '← Primeira página' })).toBeNull();
  });
});

describe('ContractsPage: a bill audit leaves the settlement question to the settlement panel', () => {
  const billAudit = {
    currency: 'EUR',
    contracted: '39.900000',
    billed: '49.900000',
    debited: null,
    status: 'DIVERGENT',
    notes: [],
    payments: [],
    alerts: null,
    findings: [
      {
        type: 'CONTRACT_MISMATCH',
        title: 'Fatura acima do contratado',
        explanation: 'Contratado 39.90 EUR, faturado 49.90 EUR.',
        delta: '10.000000',
      },
      {
        type: 'SETTLEMENT_PENDING',
        title: 'Liquidação por fechar',
        explanation: 'Falta pagar 10.00 EUR.',
        delta: '10.000000',
      },
    ],
  };

  const openBill = async () => {
    mockApi({
      ...routes(),
      'GET /finance/contracts/c1/bills': {
        body: {
          items: [{ id: 'b1', periodEnd: '2026-10-31', totalAmount: '49.900000', currency: 'EUR', periodStart: '2026-10-01' }],
          nextCursor: null,
        },
      },
      'GET /finance/bills/b1/audit': { body: billAudit },
    });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Conferir cobranças' }));
    await screen.findByRole('option', { name: /31\/10\/2026/ });
    fireEvent.change(screen.getByLabelText('Com fatura'), { target: { value: 'b1' } });
  };

  it('shows the contract mismatch but not the settlement finding the settlement panel already asks', async () => {
    await openBill();

    expect(await screen.findByText(/Fatura acima do contratado/)).toBeTruthy();
    expect(screen.queryByText(/Liquidação por fechar/)).toBeNull();
  });

  it('keeps the link button disabled until a debit is chosen', async () => {
    await openBill();

    const link = await screen.findByRole<HTMLButtonElement>('button', { name: 'Ligar débito' });
    expect(link.disabled).toBe(true);
  });
});
