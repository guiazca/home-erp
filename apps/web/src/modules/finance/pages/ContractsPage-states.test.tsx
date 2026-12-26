// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ContractsPage } from './ContractsPage';
import { addIsoDays } from '../../../lib/calendar';
import { todayIso } from '../../../lib/format';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FAILED = { status: 500, body: { title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' } };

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
const archivedProvider = { ...provider, id: 'p2', name: 'Banco Antigo', isActive: false, contractCount: 0, billCount: 0 };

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
  'GET /finance/providers': { body: [provider] },
  'GET /finance/categories/flat': { body: [] },
  'GET /people': { body: [] },
  'GET /finance/contracts/c1/history': { body: { items: [], nextCursor: null } },
  ...over,
});

const rowOf = (text: string) => screen.getByText(text).closest('tr')!;

describe('ContractsPage: a failed read is an error, never an empty screen', () => {
  it('shows the server reason when the contracts cannot be loaded', async () => {
    mockApi(routes({ 'GET /finance/contracts': FAILED }));
    renderWithClient(<ContractsPage me={ME} />);

    expect((await screen.findByRole('alert')).textContent).toContain('Falha fictícia do servidor.');
    expect(screen.queryByText('Ainda não há contratos.')).toBeNull();
  });

  it('shows the error when the suppliers cannot be loaded, even though the contracts loaded', async () => {
    mockApi(routes({ 'GET /finance/providers': FAILED }));
    renderWithClient(<ContractsPage me={ME} />);

    expect((await screen.findByRole('alert')).textContent).toContain('Falha fictícia do servidor.');
    expect(screen.queryByText('Internet')).toBeNull();
  });
});

describe('ContractsPage: the empty screen says what to do next', () => {
  it('asks for a supplier first when there are no contracts and no suppliers', async () => {
    mockApi(routes({ 'GET /finance/contracts': { body: [] }, 'GET /finance/providers': { body: [] } }));
    renderWithClient(<ContractsPage me={ME} />);

    expect(await screen.findByText('Ainda não há contratos.')).toBeTruthy();
    expect(screen.getByText('Crie primeiro um fornecedor.')).toBeTruthy();
  });

  it('invites a first contract once a supplier exists', async () => {
    mockApi(routes({ 'GET /finance/contracts': { body: [] } }));
    renderWithClient(<ContractsPage me={ME} />);

    expect(await screen.findByText('Crie um contrato para conferir o que lhe cobram.')).toBeTruthy();
  });
});

describe('ContractsPage: contract rows', () => {
  it('marks a terminated contract, names its category, and dims the row', async () => {
    mockApi(
      routes({
        'GET /finance/contracts': { body: [{ ...contract, isActive: false, category: { id: 'k1', name: 'Telecomunicações' } }] },
      }),
    );
    renderWithClient(<ContractsPage me={ME} />);

    await screen.findByText('Internet');
    const row = rowOf('Internet');
    expect(within(row).getByText('Terminado')).toBeTruthy();
    expect(within(row).getByText(/· Telecomunicações/)).toBeTruthy();
    expect(row.className).toBe('row--archived');
  });

  it('shows a variable price as «Variável» instead of an amount', async () => {
    mockApi(routes({ 'GET /finance/contracts': { body: [{ ...contract, priceType: 'VARIABLE', expectedToday: null }] } }));
    renderWithClient(<ContractsPage me={ME} />);

    expect(await screen.findByText('Variável')).toBeTruthy();
  });

  it('shows «—» for a fixed price that has no expected value yet', async () => {
    mockApi(routes({ 'GET /finance/contracts': { body: [{ ...contract, expectedToday: null }] } }));
    renderWithClient(<ContractsPage me={ME} />);

    await screen.findByText('Internet');
    expect(within(rowOf('Internet')).getByText('—')).toBeTruthy();
  });

  it('warns when an active discount ends within 60 days', async () => {
    const soon = addIsoDays(todayIso(), 10);
    mockApi(routes({ 'GET /finance/contracts': { body: [{ ...contract, discountAmount: '5.000000', promoEndsOn: soon }] } }));
    renderWithClient(<ContractsPage me={ME} />);

    await screen.findByText('Internet');
    const row = rowOf('Internet');
    expect(within(row).getByText('Desconto a terminar')).toBeTruthy();
    // Dates are written day/month/year; the expected text is built from the ISO date, not by the page's formatter.
    expect(within(row).getByText(new RegExp(`até ${soon.slice(8)}/${soon.slice(5, 7)}/${soon.slice(0, 4)}`))).toBeTruthy();
  });

  it('does not warn about a discount that ends after 60 days', async () => {
    const later = addIsoDays(todayIso(), 90);
    mockApi(routes({ 'GET /finance/contracts': { body: [{ ...contract, discountAmount: '5.000000', promoEndsOn: later }] } }));
    renderWithClient(<ContractsPage me={ME} />);

    await screen.findByText('Internet');
    expect(screen.queryByText('Desconto a terminar')).toBeNull();
  });

  it('does not warn about a discount on a terminated contract', async () => {
    const soon = addIsoDays(todayIso(), 10);
    mockApi(
      routes({
        'GET /finance/contracts': { body: [{ ...contract, isActive: false, discountAmount: '5.000000', promoEndsOn: soon }] },
      }),
    );
    renderWithClient(<ContractsPage me={ME} />);

    await screen.findByText('Internet');
    expect(screen.queryByText('Desconto a terminar')).toBeNull();
  });
});

describe('ContractsPage: suppliers', () => {
  it('shows an archived supplier as archived, and reactivates it with isActive set back to true', async () => {
    const calls = mockApi(
      routes({
        'GET /finance/providers': { body: [archivedProvider] },
        'GET /finance/contracts': { body: [] },
        'PATCH /finance/providers/p2': { body: archivedProvider },
      }),
    );
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Fornecedores' }));
    const row = rowOf('Banco Antigo');
    expect(within(row).getByText('Arquivado')).toBeTruthy();
    expect(row.className).toBe('row--archived');

    fireEvent.click(within(row).getByRole('button', { name: 'Reativar' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/finance/providers/p2')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH' && c.path === '/finance/providers/p2')!.body).toEqual({ isActive: true });
  });

  it('says when a supplier has no changes recorded', async () => {
    mockApi(routes({ 'GET /finance/providers/p1/history': { body: { items: [], nextCursor: null } } }));
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Fornecedores' }));
    const row = screen.getAllByRole('row').find((r) => r.textContent?.includes('fatura(s)'))!;
    fireEvent.click(within(row).getByRole('button', { name: 'Histórico' }));

    expect(await within(row).findByText('Sem alterações registadas.')).toBeTruthy();
  });

  it('shows the server reason when the history cannot be read, not «no changes»', async () => {
    mockApi(routes({ 'GET /finance/providers/p1/history': FAILED }));
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Fornecedores' }));
    const row = screen.getAllByRole('row').find((r) => r.textContent?.includes('fatura(s)'))!;
    fireEvent.click(within(row).getByRole('button', { name: 'Histórico' }));

    expect((await within(row).findByRole('alert')).textContent).toContain('Falha fictícia do servidor.');
    expect(within(row).queryByText('Sem alterações registadas.')).toBeNull();
  });

  it('names creation and archiving in the history, and shows an action it does not know as it came', async () => {
    mockApi(
      routes({
        'GET /finance/providers/p1/history': {
          body: {
            items: [
              { action: 'provider.created', occurredAt: '2026-12-01T09:00:00.000Z', changedFields: [] },
              { action: 'provider.archived', occurredAt: '2026-12-02T09:00:00.000Z', changedFields: [] },
              { action: 'provider.merged', occurredAt: '2026-12-03T09:00:00.000Z', changedFields: [] },
            ],
            nextCursor: null,
          },
        },
      }),
    );
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Fornecedores' }));
    const row = screen.getAllByRole('row').find((r) => r.textContent?.includes('fatura(s)'))!;
    fireEvent.click(within(row).getByRole('button', { name: 'Histórico' }));

    const items = (await within(row).findAllByRole('listitem')).map((li) => li.textContent);
    // WEB-05-10: an action the catalogue does not know is said in words, never as its code.
    expect(items).toEqual(['01/12/2026 — Fornecedor criado', '02/12/2026 — Arquivado', '03/12/2026 — Alteração registada']);
  });
});

describe('ContractsPage: the price history of a contract', () => {
  it('lists each price by its start date, with the discount, tolerance and correction wording', async () => {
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
                  discountAmount: '5.000000',
                  discountEndsOn: '2026-06-30',
                  toleranceAmount: '0.500000',
                  superseded: true,
                },
                {
                  effectiveFrom: '2026-07-01',
                  priceType: 'VARIABLE',
                  contractedAmount: null,
                  discountAmount: null,
                  discountEndsOn: null,
                  toleranceAmount: '0.000000',
                  superseded: false,
                },
                {
                  effectiveFrom: '2026-08-01',
                  priceType: 'FIXED',
                  contractedAmount: null,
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
    const summary = await screen.findByText('Preços por data de início (3)');
    const items = within(summary.closest('details')!)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    // WEB-05-03: the same money and date formats as the rest of the screen, one catalogue sentence per price.
    expect(items).toEqual([
      'Desde 01/01/2026: 39,90 €, desconto 5,00 € até 30/06/2026, tolerância 0,50 € · substituído por uma correção',
      'Desde 01/07/2026: valor variável, tolerância 0,00 €',
      'Desde 01/08/2026: sem valor, tolerância 0,00 €',
    ]);
  });
});

describe('ContractsPage: a debit without a bill has no bill settlement to ask about', () => {
  it('audits the debit without requesting any bill settlement', async () => {
    const calls = mockApi({
      ...routes(),
      'GET /finance/contracts/c1/bills': { body: { items: [], nextCursor: null } },
      'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200': {
        body: { items: [{ id: 't1', date: '2026-10-20', description: 'Débito Fictício', amount: '49.900000', currency: 'EUR' }] },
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
          findings: [],
        },
      },
    });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Conferir cobranças' }));
    await screen.findByRole('option', { name: /Débito Fictício/ });
    fireEvent.change(screen.getByLabelText('Débito sem fatura'), { target: { value: 't1' } });

    expect(await screen.findByText('Divergente')).toBeTruthy();
    expect(calls.some((c) => c.path.includes('/settlement'))).toBe(false);
  });
});

describe('ContractsPage: a variable price clears the fixed amounts on save', () => {
  it('sends no contracted or discount amount when the contract is switched to variable price', async () => {
    const calls = mockApi({ ...routes(), 'PATCH /finance/contracts/c1': { status: 204 } });
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Natureza'), { target: { value: 'VARIABLE' } });
    fireEvent.submit(screen.getByLabelText('Nome do contrato').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/finance/contracts/c1')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH' && c.path === '/finance/contracts/c1')!.body).toMatchObject({
      priceType: 'VARIABLE',
      contractedAmount: null,
      discountAmount: null,
    });
  });
});

describe('ContractsPage: the supplier history button says whether it is open', () => {
  it('reports aria-expanded false when closed and true once the history is open', async () => {
    mockApi(routes({ 'GET /finance/providers/p1/history': { body: { items: [], nextCursor: null } } }));
    renderWithClient(<ContractsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Fornecedores' }));
    const row = screen.getAllByRole('row').find((r) => r.textContent?.includes('fatura(s)'))!;
    const toggle = within(row).getByRole('button', { name: 'Histórico' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(toggle);
    await within(row).findByText('Sem alterações registadas.');
    expect(within(row).getByRole('button', { name: 'Histórico' }).getAttribute('aria-expanded')).toBe('true');
  });
});
