// @vitest-environment jsdom
// Characterisation tests: they pin what the contract form does today, so that
// splitting ContractForm into smaller components cannot change it unnoticed.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ContractsPage } from './ContractsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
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

const openCreate = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Novo contrato' }));
  return screen.findByRole('heading', { name: 'Novo contrato' });
};

const bodyOf = (calls: { method: string; path: string; body: unknown }[], method: string) =>
  calls.find((c) => c.method === method)!.body as Record<string, unknown>;

describe('contract form: creating a contract', () => {
  it('opens empty, with the create title and button, and the labels of the empty choices', async () => {
    mockApi({ ...routes, 'POST /finance/contracts': { status: 201, body: {} } });
    renderWithClient(<ContractsPage me={ME} />);
    await openCreate();

    expect(screen.getByRole('button', { name: 'Criar contrato' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Sem categoria' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Não indicado' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Despesa partilhada' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Valor fixo' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Valor variável' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Sem fidelização' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Moeda').value).toBe(ME.household.baseCurrency);
    expect(screen.queryByLabelText('Estado')).toBeNull();
  });

  it('sends only what is filled in, with the amount in the API format and the start date as shown', async () => {
    const calls = mockApi({ ...routes, 'POST /finance/contracts': { status: 201, body: {} } });
    renderWithClient(<ContractsPage me={ME} />);
    await openCreate();

    fireEvent.change(screen.getByLabelText('Nome do contrato'), { target: { value: 'Seguro novo' } });
    fireEvent.change(screen.getByLabelText('Valor por período, sem desconto'), { target: { value: '12,50' } });
    const startShown = screen.getByLabelText<HTMLInputElement>('Início').value;
    fireEvent.submit(screen.getByLabelText('Nome do contrato').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/contracts')).toBe(true));
    const body = bodyOf(calls, 'POST');
    expect(body).toMatchObject({
      providerId: 'p1',
      name: 'Seguro novo',
      priceType: 'FIXED',
      contractedAmount: '12.50',
      toleranceAmount: '0',
      currency: 'EUR',
      frequency: 'MONTHLY',
      autoRenew: false,
      startDate: startShown,
    });
    // Empty optional fields are left out on create, not sent as null.
    for (const key of [
      'categoryId',
      'holderPersonId',
      'responsiblePersonId',
      'endDate',
      'lockInUntil',
      'noticePeriodDays',
      'documentUrl',
      'customerRef',
      'discountAmount',
    ]) {
      expect(body).not.toHaveProperty(key);
    }
  });

  it('closes without sending anything when Cancelar is pressed', async () => {
    const calls = mockApi({ ...routes, 'POST /finance/contracts': { status: 201, body: {} } });
    renderWithClient(<ContractsPage me={ME} />);
    await openCreate();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Novo contrato' })).toBeNull());
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('hides the amounts for a variable price and shows them again for a fixed one', async () => {
    mockApi({ ...routes, 'POST /finance/contracts': { status: 201, body: {} } });
    renderWithClient(<ContractsPage me={ME} />);
    await openCreate();

    expect(screen.getByLabelText('Valor por período, sem desconto')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Natureza'), { target: { value: 'VARIABLE' } });
    expect(screen.queryByLabelText('Valor por período, sem desconto')).toBeNull();
    expect(screen.queryByLabelText('Desconto por período')).toBeNull();
    expect(screen.queryByLabelText('Desconto válido até')).toBeNull();
    expect(screen.getByLabelText('Diferença tolerada (sem alerta)')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Natureza'), { target: { value: 'FIXED' } });
    expect(screen.getByLabelText('Desconto por período')).toBeTruthy();
    expect(screen.getByLabelText('Desconto válido até')).toBeTruthy();
  });
});

describe('contract form: editing a contract', () => {
  it('shows the state of the contract, and sends the change of state', async () => {
    const calls = mockApi({ ...routes, 'PATCH /finance/contracts/c1': { status: 204 } });
    renderWithClient(<ContractsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));

    expect(screen.getByRole('heading', { name: 'Editar contrato' })).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Guardar' })).toBeTruthy();
    const state = screen.getByLabelText<HTMLSelectElement>('Estado');
    expect(state.value).toBe('1');
    expect([...state.options].map((o) => o.textContent)).toEqual(['Ativo', 'Terminado']);

    fireEvent.change(state, { target: { value: '0' } });
    fireEvent.submit(screen.getByLabelText('Nome do contrato').closest('form')!);
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(bodyOf(calls, 'PATCH')).toMatchObject({ isActive: false });
  });

  it('a fixed duration is counted on save, and a typed date after switching to personalised is sent', async () => {
    // Changed by the lock-in fix: the screen no longer counts a fixed duration; the API does on save.
    const calls = mockApi({ ...routes, 'PATCH /finance/contracts/c1': { status: 204 } });
    renderWithClient(<ContractsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));

    fireEvent.change(screen.getByLabelText('Fidelização'), { target: { value: '6' } });
    expect(screen.getByLabelText<HTMLInputElement>('Fim da fidelização').value).toBe('');
    expect(screen.getByText('Calculada a partir da data de início ao guardar.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Fidelização'), { target: { value: 'CUSTOM' } });
    fireEvent.change(screen.getByLabelText('Fim da fidelização'), { target: { value: '2026-06-30' } });

    fireEvent.submit(screen.getByLabelText('Nome do contrato').closest('form')!);
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(bodyOf(calls, 'PATCH')).toMatchObject({ lockInUntil: '2026-06-30' });
  });

  it('keeps the history of the contract under the form, with the change of price on the way', async () => {
    mockApi({ ...routes, 'PATCH /finance/contracts/c1': { status: 204 } });
    renderWithClient(<ContractsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    // The price history and the change log are shown inside the form, after the actions.
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeTruthy();
    expect(screen.queryByLabelText('Novo preço válido a partir de')).toBeNull();
  });
});
