// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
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
const archivedProvider = { ...provider, id: 'p2', name: 'Banco Antigo', isActive: false, contractCount: 1, billCount: 0 };
const ana = {
  id: 'pe1',
  displayName: 'Ana Sintética',
  relationship: null,
  isActive: true,
  hasLogin: false,
  isMe: false,
  role: null,
  heldAccounts: 0,
  contracts: 0,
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
  billCount: 0,
};

const routes = (over: Record<string, unknown> = {}) => ({
  'GET /finance/contracts': { body: [contract] },
  'GET /finance/providers': { body: [provider, archivedProvider] },
  'GET /finance/categories/flat': { body: [] },
  'GET /people': { body: [ana] },
  'GET /finance/contracts/c1/history': { body: { items: [], nextCursor: null } },
  'GET /finance/contracts/c1/bills': { body: { items: [], nextCursor: null } },
  'GET /finance/transactions?kind=EXPENSE&limit=200': { body: { items: [], nextCursor: null } },
  ...over,
});

const patchBody = (calls: { method: string; path: string; body: unknown }[]) =>
  calls.find((c) => c.method === 'PATCH' && c.path === '/finance/contracts/c1')!.body as Record<string, unknown>;

const submit = () => fireEvent.submit(screen.getByLabelText('Nome do contrato').closest('form')!);

describe('contract form: the supplier list keeps the supplier a contract already has', () => {
  it('offers an archived supplier when it is the one the contract uses', async () => {
    mockApi(
      routes({
        'GET /finance/contracts': { body: [{ ...contract, provider: { id: 'p2', name: 'Banco Antigo', serviceType: null } }] },
      }),
    );
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    const options = within(screen.getByLabelText('Fornecedor'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(options).toEqual(['Telecom Ficticia', 'Banco Antigo']);
  });

  it('hides archived suppliers that the contract does not use', async () => {
    mockApi(routes());
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    const options = within(screen.getByLabelText('Fornecedor'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(options).toEqual(['Telecom Ficticia']);
  });
});

describe('contract form: a category is an expense sub-category, nothing else', () => {
  it('lists only the expense sub-categories', async () => {
    mockApi(
      routes({
        'GET /finance/categories/flat': {
          body: [
            { id: 'top', name: 'Grupo Fictício', type: 'EXPENSE', parentId: null, path: 'Grupo Fictício' },
            { id: 'sub', name: 'Sub Fictícia', type: 'EXPENSE', parentId: 'top', path: 'Grupo Fictício › Sub Fictícia' },
            { id: 'inc', name: 'Receita Fictícia', type: 'INCOME', parentId: 'top', path: 'Receitas › Receita Fictícia' },
          ],
        },
      }),
    );
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    await screen.findByRole('option', { name: 'Grupo Fictício › Sub Fictícia' });
    const options = within(screen.getByLabelText('Categoria'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(options).toEqual(['Sem categoria', 'Grupo Fictício › Sub Fictícia']);
  });
});

describe('contract form: who holds and who pays is saved as chosen', () => {
  it('sends the holder and the person responsible for the expense', async () => {
    const calls = mockApi({ ...routes(), 'PATCH /finance/contracts/c1': { status: 204 } });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    await screen.findAllByRole('option', { name: 'Ana Sintética' });
    fireEvent.change(screen.getByLabelText('Titular do contrato'), { target: { value: 'pe1' } });
    fireEvent.change(screen.getByLabelText('Responsável pela despesa'), { target: { value: 'pe1' } });
    submit();

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/finance/contracts/c1')).toBe(true));
    expect(patchBody(calls)).toMatchObject({ holderPersonId: 'pe1', responsiblePersonId: 'pe1' });
  });

  it('sends the discount the user typed for a fixed price', async () => {
    const calls = mockApi({ ...routes(), 'PATCH /finance/contracts/c1': { status: 204 } });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Desconto por período'), { target: { value: '5' } });
    submit();

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/finance/contracts/c1')).toBe(true));
    // The typed value is sent as it was entered; the API stores the decimal.
    expect(patchBody(calls)).toMatchObject({ discountAmount: '5' });
  });
});

describe('contract form: a price change says what the last price was', () => {
  it('shows the date of the last price when the price is changed', async () => {
    mockApi(
      routes({
        'GET /finance/contracts': {
          body: [
            {
              ...contract,
              priceHistory: [
                {
                  effectiveFrom: '2026-01-01',
                  priceType: 'FIXED',
                  contractedAmount: '39.900000',
                  discountAmount: null,
                  discountEndsOn: null,
                  toleranceAmount: '0.000000',
                  superseded: false,
                },
              ],
            },
          ],
        },
      }),
    );
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Valor por período, sem desconto'), { target: { value: '45' } });

    expect(await screen.findByText(/Último preço desde 01\/01\/2026/)).toBeTruthy();
  });
});
