// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ContractsPage } from './ContractsPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const provider = { id: 'p1', name: 'Telecom Ficticia', serviceType: null, country: null, notes: null, isActive: true, contractCount: 1, billCount: 0 };
const contract = {
  id: 'c1', name: 'Internet', provider: { id: 'p1', name: 'Telecom Ficticia', serviceType: null }, category: null,
  priceType: 'FIXED', customerRef: '****9876', contractedAmount: '39.900000', discountAmount: null, toleranceAmount: '0.000000',
  expectedToday: '39.900000', currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-01-01', endDate: null, promoEndsOn: null,
  isActive: true, billCount: 0,
};
const routes = {
  'GET /contracts': { body: [contract] },
  'GET /providers': { body: [provider] },
  'GET /categories/flat': { body: [] },
  'GET /people': { body: [] },
  'GET /contracts/c1/history': { body: { items: [], nextCursor: null } },
};

describe('ContractsPage', () => {
  it('shows contracts and suppliers to a read-only member without write controls (issue #152)', async () => {
    mockApi({ ...routes, 'GET /contracts/c1/bills': { body: { items: [], nextCursor: null } } });
    renderWithClient(<ContractsPage me={ME} />, { ...ME, readOnly: true });

    expect(await screen.findByText('Internet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Conferir cobranças' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Novo contrato' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Arquivar' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Fornecedores' }));
    const panel = (await screen.findByRole('heading', { name: 'Fornecedores' })).closest('section')!;
    expect(within(panel).getByText(/Telecom Ficticia/)).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'Criar fornecedor' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Arquivar' })).toBeNull();
  });

  it('shows the three levels and the explanation the API gives for a divergent debit', async () => {
    mockApi({
      ...routes,
      'GET /contracts/c1/bills': { body: { items: [], nextCursor: null } },
      'GET /transactions?kind=EXPENSE&limit=200': { body: { items: [{ id: 't1', date: '2026-10-20', description: 'Débito', amount: '49.900000', currency: 'EUR' }] } },
      'GET /contracts/c1/debits/t1/audit': {
        body: {
          currency: 'EUR', contracted: '39.900000', billed: null, debited: '49.900000', status: 'DIVERGENT', notes: [], payments: [], alerts: null,
          findings: [{ type: 'CONTRACT_MISMATCH', title: 'Valor debitado acima do contratado', explanation: 'Contratado 39.90 EUR, debitado 49.90 EUR: diferença de 10.00 EUR.', delta: '10.000000' }],
        },
      },
    });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Conferir cobranças' }));
    await screen.findByRole('option', { name: /Débito/ });
    fireEvent.change(screen.getByLabelText('Débito sem fatura'), { target: { value: 't1' } });

    expect(await screen.findByText(/diferença de 10\.00 EUR/)).toBeTruthy();
    expect(screen.getByText('Divergente')).toBeTruthy();
  });

  it('does not overwrite the masked customer reference when editing', async () => {
    const calls = mockApi({ ...routes, 'PATCH /contracts/c1': { status: 204 } });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.submit(screen.getByLabelText('Nome do contrato').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    const body = calls.find((c) => c.method === 'PATCH')!.body as Record<string, unknown>;
    expect(body).not.toHaveProperty('customerRef');
    expect(body).toMatchObject({ contractedAmount: '39.90', discountAmount: null, toleranceAmount: '0.00' });
  });

  it('asks for the past price confirmation again when the start date changes', async () => {
    const calls = mockApi({ ...routes, 'PATCH /contracts/c1': { status: 204 } });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Valor por período, sem desconto'), { target: { value: '44,90' } });
    const from = screen.getByLabelText('Novo preço válido a partir de');
    const confirmation = () => screen.getByRole<HTMLInputElement>('checkbox', { name: /Confirmo que este preço/ });
    fireEvent.change(from, { target: { value: '2026-03-01' } });
    fireEvent.click(confirmation());
    expect(confirmation().checked).toBe(true);

    fireEvent.change(from, { target: { value: '2026-02-01' } });
    expect(confirmation().checked).toBe(false);

    fireEvent.submit(screen.getByLabelText('Nome do contrato').closest('form')!);
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    const body = calls.find((c) => c.method === 'PATCH')!.body as Record<string, unknown>;
    expect(body).toMatchObject({ priceEffectiveFrom: '2026-02-01' });
    expect(body).not.toHaveProperty('confirmPastPrice');
  });
});
