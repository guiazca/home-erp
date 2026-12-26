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
};

describe('ContractsPage', () => {
  it('shows the three levels and the explanation the API gives for a divergent debit', async () => {
    mockApi({
      ...routes,
      'GET /finance/contracts/c1/bills': { body: { items: [], nextCursor: null } },
      'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200': {
        body: { items: [{ id: 't1', date: '2026-10-20', description: 'Débito', amount: '49.900000', currency: 'EUR' }] },
      },
      'GET /finance/contracts/c1/debits/t1/audit': {
        body: {
          currency: 'EUR',
          contracted: '39.900000',
          billed: null,
          debited: '49.900000',
          status: 'DIVERGENT',
          notes: [],
          payments: [],
          alerts: null,
          findings: [
            {
              type: 'CONTRACT_MISMATCH',
              title: 'Valor debitado acima do contratado',
              explanation: 'Contratado 39.90 EUR, debitado 49.90 EUR: diferença de 10.00 EUR.',
              delta: '10.000000',
            },
          ],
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
    const calls = mockApi({ ...routes, 'PATCH /finance/contracts/c1': { status: 204 } });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.submit(screen.getByLabelText('Nome do contrato').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    const body = calls.find((c) => c.method === 'PATCH')!.body as Record<string, unknown>;
    expect(body).not.toHaveProperty('customerRef');
    expect(body).toMatchObject({ contractedAmount: '39.90', discountAmount: null, toleranceAmount: '0.00' });
  });

  it('asks for the past price confirmation again when the start date changes', async () => {
    const calls = mockApi({ ...routes, 'PATCH /finance/contracts/c1': { status: 204 } });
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

  it('sends the lock-in end, notice period and auto-renewal, and clears the notice when emptied', async () => {
    const calls = mockApi({ ...routes, 'PATCH /finance/contracts/c1': { status: 204 } });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Fim da fidelização'), { target: { value: '2027-03-31' } });
    fireEvent.change(screen.getByLabelText('Pré-aviso (dias)'), { target: { value: '30' } });
    fireEvent.click(screen.getByLabelText('Renovação automática'));
    fireEvent.submit(screen.getByLabelText('Nome do contrato').closest('form')!);
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')!.body).toMatchObject({
      lockInUntil: '2027-03-31',
      noticePeriodDays: 30,
      autoRenew: true,
    });
  });

  it('sends a fixed lock-in duration as months, not as a computed date, and the document link', async () => {
    const calls = mockApi({ ...routes, 'PATCH /finance/contracts/c1': { status: 204 } });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Fidelização'), { target: { value: '12' } });
    expect(screen.getByLabelText<HTMLInputElement>('Fim da fidelização').disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Ligação ao documento'), { target: { value: 'https://paperless.example.test/documents/7' } });
    fireEvent.submit(screen.getByLabelText('Nome do contrato').closest('form')!);
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    const body = calls.find((c) => c.method === 'PATCH')!.body as Record<string, unknown>;
    expect(body).toMatchObject({ lockInMonths: 12, documentUrl: 'https://paperless.example.test/documents/7' });
    expect(body).not.toHaveProperty('lockInUntil');
  });

  it('shows the lock-in end the API stored for a fixed duration, and the duration it is', async () => {
    mockApi({ ...routes, 'GET /finance/contracts': { body: [{ ...contract, lockInUntil: '2026-12-31', lockInMonths: 12 }] } });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    expect(screen.getByLabelText<HTMLSelectElement>('Fidelização').value).toBe('12');
    expect(screen.getByLabelText<HTMLInputElement>('Fim da fidelização').value).toBe('2026-12-31');
  });

  it('does not show the stored end of a fixed duration once the start date changes', async () => {
    mockApi({
      ...routes,
      'GET /finance/contracts': { body: [{ ...contract, startDate: '2026-01-01', lockInUntil: '2026-12-31', lockInMonths: 12 }] },
    });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Início'), { target: { value: '2026-03-01' } });
    expect(screen.getByLabelText<HTMLInputElement>('Fim da fidelização').value).toBe('');
    expect(screen.getByText('Calculada a partir da data de início ao guardar.')).toBeTruthy();
  });

  it('offers Abrir contrato only for web links', async () => {
    mockApi({
      ...routes,
      'GET /finance/contracts': { body: [{ ...contract, documentUrl: 'https://paperless.example.test/documents/7' }] },
    });
    renderWithClient(<ContractsPage me={ME} />);
    const link = await screen.findByRole('link', { name: 'Abrir contrato' });
    expect(link.getAttribute('href')).toBe('https://paperless.example.test/documents/7');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  it('does not render a link for a non-web value', async () => {
    mockApi({ ...routes, 'GET /finance/contracts': { body: [{ ...contract, documentUrl: 'javascript:alert(1)' }] } });
    renderWithClient(<ContractsPage me={ME} />);
    await screen.findByText('Internet');
    expect(screen.queryByRole('link', { name: 'Abrir contrato' })).toBeNull();
  });
});

describe('ContractsPage supplier form', () => {
  it('edits the service type and country, sending the country in capitals', async () => {
    const calls = mockApi({ ...routes, 'PATCH /finance/providers/p1': { status: 200, body: provider } });
    renderWithClient(<ContractsPage me={ME} />);

    // The supplier section opens from its button; the row is the one with the invoice count, not the contract's.
    fireEvent.click(await screen.findByRole('button', { name: 'Fornecedores' }));
    const row = screen.getAllByRole('row').find((r) => r.textContent?.includes('fatura(s)'))!;
    fireEvent.click(within(row).getByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Tipo de serviço'), { target: { value: 'Telecomunicações' } });
    fireEvent.change(screen.getByLabelText('País (2 letras)'), { target: { value: 'pt' } });
    fireEvent.submit(screen.getByLabelText('Nome (a editar)').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/finance/providers/p1')).toBe(true));
    const body = calls.find((c) => c.method === 'PATCH' && c.path === '/finance/providers/p1')!.body;
    expect(body).toEqual({ name: 'Telecom Ficticia', notes: null, serviceType: 'Telecomunicações', country: 'PT' });
  });

  it('creates a supplier without empty optional fields', async () => {
    const calls = mockApi({ ...routes, 'POST /finance/providers': { status: 201, body: provider } });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Fornecedores' }));
    fireEvent.change(await screen.findByLabelText('Nome do novo fornecedor'), { target: { value: 'Banco Ficticio' } });
    fireEvent.submit(screen.getByLabelText('Nome do novo fornecedor').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/providers')).toBe(true));
    expect(calls.find((c) => c.method === 'POST' && c.path === '/finance/providers')!.body).toEqual({ name: 'Banco Ficticio' });
  });

  it('shows the supplier history with the names of the changed fields and no values, and reads the next page', async () => {
    const calls = mockApi({
      ...routes,
      'GET /finance/providers/p1/history': {
        body: {
          items: [{ action: 'provider.updated', occurredAt: '2026-12-20T10:00:00.000Z', changedFields: ['name', 'notes'] }],
          nextCursor: 'e1',
        },
      },
    });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Fornecedores' }));
    const row = screen.getAllByRole('row').find((r) => r.textContent?.includes('fatura(s)'))!;
    fireEvent.click(within(row).getByRole('button', { name: 'Histórico' }));

    await within(row).findByText(/Dados alterados \(nome, notas\)/);
    // Only the names of the fields: the entry says what changed, not the values.
    const entry = within(row).getAllByRole('listitem')[0]!;
    expect(entry.textContent).toBe('20/12/2026 — Dados alterados (nome, notas)');
    expect(within(row).getByRole('button', { name: 'Mostrar mais alterações' })).toBeTruthy();
    expect(calls.some((c) => c.method === 'GET' && c.path === '/finance/providers/p1/history')).toBe(true);
  });
});

describe('new contract form focus (UI-013)', () => {
  it('returns the focus to «Novo contrato» when the form closes', async () => {
    mockApi(routes);
    renderWithClient(<ContractsPage me={ME} />);
    const trigger = await screen.findByRole('button', { name: 'Novo contrato' });
    await waitFor(() => expect(trigger.hasAttribute('disabled')).toBe(false));
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });
});
