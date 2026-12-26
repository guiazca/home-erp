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
  lockInMonths: null,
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

const billAudit = (over: Record<string, unknown> = {}) => ({
  currency: 'EUR',
  contracted: '39.900000',
  billed: '39.900000',
  debited: null,
  status: 'CONFORMANT',
  notes: [],
  payments: [],
  alerts: null,
  findings: [],
  ...over,
});

const openChecks = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Conferir cobranças' }));
};

describe('ContractsPage: the page waits for every list it needs', () => {
  it('keeps showing the loading text while the suppliers are still on their way', async () => {
    const calls = mockApi({
      ...routes(),
      'GET /finance/providers': () => new Promise(() => {}),
    });
    renderWithClient(<ContractsPage me={ME} />);

    await waitFor(() => expect(calls.some((c) => c.path === '/finance/contracts')).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByText('A carregar…')).toBeTruthy();
    expect(screen.queryByText('Internet')).toBeNull();
  });
});

describe('ContractsPage: the selected contract is marked as pressed', () => {
  it('toggles aria-pressed on the checks button of the chosen contract', async () => {
    mockApi(routes());
    renderWithClient(<ContractsPage me={ME} />);

    const toggle = await screen.findByRole('button', { name: 'Conferir cobranças' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Conferir cobranças' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('ContractsPage: an edit keeps the active state and the lock-in preset of the contract', () => {
  it('sends isActive as it is stored', async () => {
    const calls = mockApi({ ...routes(), 'PATCH /finance/contracts/c1': { status: 204 } });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.submit(screen.getByLabelText('Nome do contrato').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/finance/contracts/c1')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH' && c.path === '/finance/contracts/c1')!.body).toMatchObject({ isActive: true });
  });

  it('shows a 12-month lock-in as the 12-month preset, with its stored end date', async () => {
    mockApi(
      routes({
        'GET /finance/contracts': { body: [{ ...contract, lockInUntil: '2027-01-01', lockInMonths: 12 }] },
      }),
    );
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    expect(screen.getByLabelText<HTMLSelectElement>('Fidelização').value).toBe('12');
    expect(screen.getByLabelText<HTMLInputElement>('Fim da fidelização').value).toBe('2027-01-01');
  });
});

describe('ContractsPage: a debit audit shows a dash when nothing was billed', () => {
  it('shows the dash for the billed amount, not a formatted zero', async () => {
    mockApi(
      routes({
        'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200': {
          body: {
            items: [{ id: 't1', date: '2026-10-20', description: 'Débito Fictício', amount: '39.900000', currency: 'EUR' }],
            nextCursor: null,
          },
        },
        'GET /finance/contracts/c1/debits/t1/audit': {
          body: { ...billAudit({ billed: null, debited: '39.900000' }) },
        },
      }),
    );
    renderWithClient(<ContractsPage me={ME} />);

    await openChecks();
    await screen.findByRole('option', { name: /Débito Fictício/ });
    fireEvent.change(screen.getByLabelText('Débito sem fatura'), { target: { value: 't1' } });

    expect(await screen.findByText('—')).toBeTruthy();
  });
});

describe('ContractsPage: a payment that was made from a larger debit says so', () => {
  it('notes the debit total only where it differs from the amount paid', async () => {
    const payment = (over: Record<string, unknown>) => ({
      transactionId: 'x',
      date: '2026-10-20',
      description: 'Pagamento Fictício',
      amount: '39.900000',
      debitTotal: null,
      accounts: ['Conta Fictícia'],
      ...over,
    });
    mockApi(
      routes({
        'GET /finance/contracts/c1/bills': {
          body: {
            items: [{ id: 'b1', periodEnd: '2026-10-31', totalAmount: '39.900000', currency: 'EUR', periodStart: '2026-10-01' }],
            nextCursor: null,
          },
        },
        'GET /finance/bills/b1/audit': {
          body: billAudit({
            payments: [
              payment({ transactionId: 'p1', description: 'Pagamento parcial', debitTotal: '49.900000' }),
              payment({ transactionId: 'p2', description: 'Pagamento igual', debitTotal: '39.900000' }),
            ],
          }),
        },
      }),
    );
    renderWithClient(<ContractsPage me={ME} />);

    await openChecks();
    await screen.findByRole('option', { name: /31\/10\/2026/ });
    fireEvent.change(screen.getByLabelText('Com fatura'), { target: { value: 'b1' } });

    const partial = (await screen.findByText(/Pagamento parcial/)).closest('.spread')!;
    expect(partial.textContent).toContain('de um débito de');
    const equal = screen.getByText(/Pagamento igual/).closest('.spread')!;
    expect(equal.textContent).not.toContain('de um débito de');
  });
});

describe('ContractsPage: linking a debit needs a readable share as well as a debit', () => {
  it('stays disabled while the share cannot be read, even with a debit chosen', async () => {
    mockApi(
      routes({
        'GET /finance/contracts/c1/bills': {
          body: {
            items: [{ id: 'b1', periodEnd: '2026-10-31', totalAmount: '39.900000', currency: 'EUR', periodStart: '2026-10-01' }],
            nextCursor: null,
          },
        },
        'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200': {
          body: {
            items: [{ id: 't1', date: '2026-10-20', description: 'Débito Fictício', amount: '39.900000', currency: 'EUR' }],
            nextCursor: null,
          },
        },
        'GET /finance/bills/b1/audit': { body: billAudit() },
      }),
    );
    renderWithClient(<ContractsPage me={ME} />);

    await openChecks();
    await screen.findByRole('option', { name: /31\/10\/2026/ });
    fireEvent.change(screen.getByLabelText('Com fatura'), { target: { value: 'b1' } });
    fireEvent.change(await screen.findByLabelText('Ligar um débito a esta fatura'), { target: { value: 't1' } });

    const link = screen.getByRole<HTMLButtonElement>('button', { name: 'Ligar débito' });
    expect(link.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Valor para esta fatura'), { target: { value: 'não é um valor' } });
    expect(link.disabled).toBe(true);
  });
});

describe('ContractsPage: the supplier panel stays open after the first supplier is saved', () => {
  it('keeps the supplier form on screen once the list refreshes with the new supplier', async () => {
    let saved = false;
    const calls = mockApi({
      ...routes({ 'GET /finance/contracts': { body: [] } }),
      'GET /finance/providers': () => ({ body: saved ? [provider] : [] }),
      'POST /finance/providers': () => {
        saved = true;
        return { status: 201, body: provider };
      },
    });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.change(await screen.findByLabelText('Nome do novo fornecedor'), { target: { value: 'Telecom Ficticia' } });
    fireEvent.submit(screen.getByLabelText('Nome do novo fornecedor').closest('form')!);

    await waitFor(() => expect(calls.filter((c) => c.method === 'GET' && c.path === '/finance/providers').length).toBeGreaterThan(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByLabelText('Nome do novo fornecedor')).toBeTruthy();
  });
});
