// @vitest-environment jsdom
/**
 * Senior review, section «sem severidade» (lote 05 do frontend): regression tests for the contract and
 * supplier screen. Each test names the finding it guards.
 */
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
  billCount: 0,
};
const contract = {
  id: 'c1',
  name: 'Internet',
  provider: { id: 'p1', name: 'Telecom Ficticia', serviceType: null },
  category: null,
  priceType: 'FIXED',
  customerRef: '****9876',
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
  billCount: 0,
};

const routes = {
  'GET /finance/contracts': { body: [contract] },
  'GET /finance/providers': { body: [provider] },
  'GET /finance/categories/flat': { body: [] },
  'GET /people': { body: [] },
  'GET /finance/contracts/c1/history': { body: { items: [], nextCursor: null } },
  'GET /finance/contracts/c1/bills': { body: { items: [], nextCursor: null } },
};

/** Whether the unsaved-changes guard is armed: it cancels the page unload while the form is dirty. */
const guardArmed = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('ContractsPage: unsaved changes (WEB-05-02)', () => {
  it('is armed when only the lock-in preset of an existing contract changes', async () => {
    mockApi({ ...routes });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    await screen.findByLabelText('Fidelização');
    expect(guardArmed()).toBe(false);

    fireEvent.change(screen.getByLabelText('Fidelização'), { target: { value: '12' } });
    expect(guardArmed()).toBe(true);
  });
});

describe('ContractsPage: contract history states (WEB-05-05)', () => {
  it('says there are no recorded changes, instead of showing nothing, when the history is empty', async () => {
    mockApi({ ...routes });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    expect(await screen.findByText('Sem alterações registadas.')).toBeTruthy();
  });
});

describe('ContractsPage: supplier country (WEB-05-08)', () => {
  it('sends the country of a new supplier in capitals, as the edit does', async () => {
    const calls = mockApi({ ...routes, 'POST /finance/providers': { status: 201, body: { ...provider, id: 'p9' } } });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Fornecedores' }));
    fireEvent.change(screen.getByLabelText('Nome do novo fornecedor'), { target: { value: 'Banco Ficticio' } });
    fireEvent.change(screen.getByLabelText('País (2 letras)'), { target: { value: 'br' } });
    fireEvent.submit(screen.getByLabelText('Nome do novo fornecedor').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/providers')).toBe(true));
    const body = calls.find((c) => c.method === 'POST' && c.path === '/finance/providers')!.body as Record<string, unknown>;
    expect(body).toMatchObject({ name: 'Banco Ficticio', country: 'BR' });
  });
});

describe('ContractsPage: a status the catalogue does not know (WEB-05-09)', () => {
  it('shows a neutral label instead of breaking the contract checks', async () => {
    mockApi({
      ...routes,
      'GET /finance/contracts/c1/bills': {
        body: {
          items: [{ id: 'b1', periodEnd: '2026-10-31', totalAmount: '49.900000', currency: 'EUR', periodStart: '2026-10-01' }],
          nextCursor: null,
        },
      },
      'GET /finance/bills/b1/audit': {
        body: {
          status: 'NOVO_ESTADO',
          currency: 'EUR',
          contracted: '39.900000',
          billed: '49.900000',
          debited: null,
          notes: [],
          payments: [],
          alerts: null,
          findings: [],
        },
      },
    });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Conferir cobranças' }));
    await screen.findByRole('option', { name: /31\/10\/2026/ });
    fireEvent.change(screen.getByLabelText('Com fatura'), { target: { value: 'b1' } });

    expect(await screen.findByText('Estado desconhecido')).toBeTruthy();
    expect(screen.queryByText(/NOVO_ESTADO/)).toBeNull();
  });
});
