// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { UtilitiesPage } from './UtilitiesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const provider = { id: 'p1', name: 'Fornecedor Ficticio', serviceType: 'electricity', country: 'PT' };
const noType = { id: 'p3', name: 'Sem Tipo Fictício', serviceType: null, country: null };
const unknownType = { id: 'p4', name: 'Tipo Raro Fictício', serviceType: 'solar', country: 'PT' };
const contract = { id: 'ct1', name: 'Contrato Fictício', currency: 'EUR', provider: { id: 'p1', name: 'Fornecedor Ficticio' } };

const providerRoutes = (list: unknown[]) => ({
  'GET /finance/providers': { body: list },
  'GET /finance/bills/history/p1': { body: [] },
  'GET /finance/bills/list/p1?limit=20': { body: { items: [], nextCursor: null } },
  'GET /finance/bills/history/p3': { body: [] },
  'GET /finance/bills/list/p3?limit=20': { body: { items: [], nextCursor: null } },
  'GET /finance/contracts': { body: [contract] },
});

describe('utilities: a user with no supplier is asked to create one', () => {
  it('shows the empty state with the reason to create a supplier', async () => {
    mockApi(providerRoutes([]));
    renderWithClient(<UtilitiesPage me={ME} />);

    expect(await screen.findByText('Ainda não há fornecedores.')).toBeTruthy();
  });
});

describe('utilities: creating a supplier', () => {
  it('sends the name, the default service type and the country, then selects the new supplier', async () => {
    let created = false;
    const calls = mockApi({
      ...providerRoutes([]),
      'GET /finance/providers': () => ({
        body: created ? [{ id: 'p2', name: 'Fornecedor Novo', serviceType: 'electricity', country: 'PT' }] : [],
      }),
      'POST /finance/providers': () => {
        created = true;
        return { status: 201, body: { id: 'p2', name: 'Fornecedor Novo', serviceType: 'electricity', country: 'PT' } };
      },
      'GET /finance/bills/history/p2': { body: [] },
      'GET /finance/bills/list/p2?limit=20': { body: { items: [], nextCursor: null } },
    });
    renderWithClient(
      <UtilitiesPage me={{ ...ME, preferences: { country: 'PT', language: null, currency: null, timezone: null, startPage: null } }} />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Novo fornecedor' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Fornecedor Novo' } });
    fireEvent.submit(screen.getByLabelText('Nome').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/providers')).toBe(true));
    expect(calls.find((c) => c.method === 'POST' && c.path === '/finance/providers')!.body).toEqual({
      name: 'Fornecedor Novo',
      serviceType: 'electricity',
      country: 'PT',
    });
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Novo fornecedor', level: 2 })).toBeNull());
    expect(screen.getByLabelText<HTMLSelectElement>('Fornecedor').value).toBe('p2');
  });

  it('leaves the country out when it is cleared', async () => {
    const calls = mockApi({
      ...providerRoutes([]),
      'POST /finance/providers': { status: 201, body: provider },
    });
    renderWithClient(<UtilitiesPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Novo fornecedor' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Fornecedor Novo' } });
    fireEvent.change(screen.getByLabelText('País'), { target: { value: '' } });
    fireEvent.submit(screen.getByLabelText('Nome').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/providers')).toBe(true));
    expect(calls.find((c) => c.method === 'POST' && c.path === '/finance/providers')!.body).not.toHaveProperty('country');
  });

  it('shows the server reason when the supplier is refused, and keeps the form open', async () => {
    mockApi({
      ...providerRoutes([]),
      'POST /finance/providers': {
        status: 422,
        body: { type: 'x', title: 'Nome repetido', status: 422, detail: 'Já existe um fornecedor com esse nome fictício.' },
      },
    });
    renderWithClient(<UtilitiesPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Novo fornecedor' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Fornecedor Ficticio' } });
    fireEvent.submit(screen.getByLabelText('Nome').closest('form')!);

    expect(await screen.findByText('Já existe um fornecedor com esse nome fictício.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Novo fornecedor', level: 2 })).toBeTruthy();
  });
});

describe('utilities: the supplier list names each service in words', () => {
  it('shows a dash for a supplier with no service type and the raw type when it is unknown', async () => {
    mockApi(providerRoutes([provider, noType, unknownType]));
    renderWithClient(<UtilitiesPage me={ME} />);

    const select = await screen.findByLabelText('Fornecedor');
    const options = within(select)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(options).toEqual(['Fornecedor Ficticio — Eletricidade', 'Sem Tipo Fictício — —', 'Tipo Raro Fictício — solar']);
  });

  it('shows the chosen supplier, not the first one, after the user picks another', async () => {
    const calls = mockApi(providerRoutes([provider, noType]));
    renderWithClient(<UtilitiesPage me={ME} />);

    fireEvent.change(await screen.findByLabelText('Fornecedor'), { target: { value: 'p3' } });

    await waitFor(() => expect(calls.some((c) => c.path === '/finance/bills/list/p3?limit=20')).toBe(true));
  });
});

describe('utilities: registering a bill', () => {
  const openBill = async () => {
    const calls = mockApi({
      ...providerRoutes([provider]),
      'POST /finance/bills': { status: 201, body: { id: 'b1' } },
    });
    renderWithClient(<UtilitiesPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Registar fatura' }));
    await screen.findByRole('heading', { name: 'Registar fatura — Fornecedor Ficticio' });
    return calls;
  };

  it('sends the period, the contract and its currency, the consumption and the lines', async () => {
    const calls = await openBill();

    fireEvent.change(screen.getByLabelText('Início do período'), { target: { value: '2026-10-01' } });
    fireEvent.change(screen.getByLabelText('Fim do período'), { target: { value: '2026-10-31' } });
    fireEvent.change(screen.getByLabelText('Total'), { target: { value: '50' } });
    fireEvent.change(screen.getByLabelText('Contrato (opcional)'), { target: { value: 'ct1' } });
    fireEvent.change(screen.getByLabelText('N.º da fatura (opcional)'), { target: { value: 'F-2026-10' } });
    fireEvent.change(screen.getByLabelText(/Consumo \(opcional\)/), { target: { value: '120' } });
    fireEvent.change(screen.getByLabelText('Tipo de leitura'), { target: { value: 'ACTUAL' } });
    fireEvent.change(screen.getByLabelText('Leitura anterior'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Leitura atual'), { target: { value: '1120' } });
    fireEvent.change(screen.getByLabelText('Consumo (EUR, opcional)'), { target: { value: '40' } });
    fireEvent.change(screen.getByLabelText('Impostos (EUR, opcional)'), { target: { value: '10' } });
    fireEvent.submit(screen.getByLabelText('Início do período').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/bills')).toBe(true));
    const body = calls.find((c) => c.method === 'POST' && c.path === '/finance/bills')!.body as Record<string, unknown>;
    expect(body).toMatchObject({
      providerId: 'p1',
      contractId: 'ct1',
      billNumber: 'F-2026-10',
      periodStart: '2026-10-01',
      periodEnd: '2026-10-31',
      currency: 'EUR',
      consumptionUnit: 'kWh',
      readingKind: 'ACTUAL',
    });
    expect(body.lines).toHaveLength(2);
  });

  it('sends no contract and no consumption when they are left empty', async () => {
    const calls = await openBill();

    fireEvent.change(screen.getByLabelText('Início do período'), { target: { value: '2026-10-01' } });
    fireEvent.change(screen.getByLabelText('Fim do período'), { target: { value: '2026-10-31' } });
    fireEvent.change(screen.getByLabelText('Total'), { target: { value: '50' } });
    fireEvent.submit(screen.getByLabelText('Início do período').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/bills')).toBe(true));
    const body = calls.find((c) => c.method === 'POST' && c.path === '/finance/bills')!.body as Record<string, unknown>;
    expect(body).not.toHaveProperty('contractId');
    expect(body).not.toHaveProperty('consumption');
    expect(body).not.toHaveProperty('readingKind');
    expect(body).not.toHaveProperty('consumptionUnit');
  });

  it('shows the server reason when the bill is refused', async () => {
    mockApi({
      ...providerRoutes([provider]),
      'POST /finance/bills': {
        status: 422,
        body: { type: 'x', title: 'Fatura inválida', status: 422, detail: 'Período fictício sobreposto.' },
      },
    });
    renderWithClient(<UtilitiesPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Registar fatura' }));
    await screen.findByRole('heading', { name: 'Registar fatura — Fornecedor Ficticio' });

    fireEvent.change(screen.getByLabelText('Total'), { target: { value: '50' } });
    fireEvent.submit(screen.getByLabelText('Início do período').closest('form')!);

    expect(await screen.findByText('Período fictício sobreposto.')).toBeTruthy();
  });
});
