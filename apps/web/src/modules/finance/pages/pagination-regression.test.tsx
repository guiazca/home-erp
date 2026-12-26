// @vitest-environment jsdom
/**
 * PRF-001 (transaction list capped at 100 rows) and UI-008 (debit selector capped
 * at the 200 most recent expenses). Real pages, fake HTTP server: every
 * assertion is on what the screen shows or on the request it sent.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { TransactionsPage } from './TransactionsPage';
import { ContractsPage } from './ContractsPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row = (id: string, description: string, date: string, over: Record<string, unknown> = {}) => ({
  id,
  kind: 'EXPENSE',
  status: 'CLEARED',
  description,
  date,
  merchant: null,
  category: null,
  accounts: [{ id: 'a1', name: 'Conta Ficticia', kind: 'ASSET', amount: '-10.000000' }],
  amount: '10.000000',
  currency: 'EUR',
  refundLinked: '0.000000',
  installment: null,
  ...over,
});

const gets = (calls: FetchCall[]) =>
  calls.filter((c) => c.method === 'GET' && c.path.startsWith('/finance/transactions')).map((c) => c.path);

describe('PRF-001: transaction list beyond the first 100 rows', () => {
  // The audit case: 100 future instalments sort first and hide what was already spent.
  const future = Array.from({ length: 100 }, (_, i) =>
    row(`f${i}`, `Prestação futura ${i}`, `2027-${String((i % 12) + 1).padStart(2, '0')}-15`, {
      installment: { sequence: i + 2, total: 120, planDescription: 'Compra parcelada', purchaseDate: '2026-11-01' },
    }),
  );
  const spent = [row('s1', 'Supermercado de novembro', '2026-11-20'), row('s2', 'Farmácia', '2026-11-18')];
  const base = { 'GET /finance/accounts': { body: [] }, 'GET /finance/categories/flat': { body: [] }, 'GET /finance/cards': { body: [] } };

  const renderList = () => renderWithClient(<TransactionsPage me={ME} />);

  it('reaches what was spent behind 100 future instalments, then returns to the first page', async () => {
    const calls = mockApi({
      ...base,
      'GET /finance/transactions?limit=100': { body: { items: future, nextCursor: 'f99' } },
      'GET /finance/transactions?cursor=f99&limit=100': { body: { items: spent, nextCursor: null } },
    });
    renderList();

    expect(await screen.findByText('Prestação futura 0')).toBeTruthy();
    expect(screen.queryByText('Supermercado de novembro')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Próxima página/ }));

    expect(await screen.findByText('Supermercado de novembro')).toBeTruthy();
    expect(screen.getByText('Farmácia')).toBeTruthy();
    expect(screen.queryByText('Prestação futura 0')).toBeNull();
    expect(gets(calls)).toContain('/finance/transactions?cursor=f99&limit=100');
    // Last page: no next button.
    expect(screen.queryByRole('button', { name: /Próxima página/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Primeira página/ }));
    expect(await screen.findByText('Prestação futura 0')).toBeTruthy();
    expect(screen.queryByText('Supermercado de novembro')).toBeNull();
  });

  it('searching after paging asks the API from the start, over every row', async () => {
    const calls = mockApi({
      ...base,
      'GET /finance/transactions?limit=100': { body: { items: future, nextCursor: 'f99' } },
      'GET /finance/transactions?cursor=f99&limit=100': { body: { items: spent, nextCursor: null } },
      'GET /finance/transactions?search=Farm&limit=100': { body: { items: [spent[1]], nextCursor: null } },
    });
    renderList();
    fireEvent.click(await screen.findByRole('button', { name: /Próxima página/ }));
    await screen.findByText('Supermercado de novembro');

    fireEvent.change(screen.getByLabelText('Pesquisar'), { target: { value: 'Farm' } });

    expect(await screen.findByText('Farmácia')).toBeTruthy();
    expect(screen.queryByText('Supermercado de novembro')).toBeNull();
    expect(gets(calls).at(-1)).toBe('/finance/transactions?search=Farm&limit=100');
    expect(gets(calls).some((p) => p.includes('search=Farm') && p.includes('cursor='))).toBe(false);
  });

  it('changing the type filter after paging drops the cursor', async () => {
    const calls = mockApi({
      ...base,
      'GET /finance/transactions?limit=100': { body: { items: future, nextCursor: 'f99' } },
      'GET /finance/transactions?cursor=f99&limit=100': { body: { items: spent, nextCursor: null } },
      'GET /finance/transactions?kind=INCOME&limit=100': {
        body: { items: [row('i1', 'Salário', '2026-11-25', { kind: 'INCOME' })], nextCursor: null },
      },
    });
    renderList();
    fireEvent.click(await screen.findByRole('button', { name: /Próxima página/ }));
    await screen.findByText('Supermercado de novembro');

    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'INCOME' } });

    expect(await screen.findByText('Salário')).toBeTruthy();
    expect(gets(calls).at(-1)).toBe('/finance/transactions?kind=INCOME&limit=100');
    expect(screen.queryByRole('button', { name: /Primeira página/ })).toBeNull();
  });

  it('a later page that came back empty says so and still leads back to the first page', async () => {
    mockApi({
      ...base,
      'GET /finance/transactions?limit=100': { body: { items: future, nextCursor: 'f99' } },
      // Rows cancelled meanwhile: the next page is empty.
      'GET /finance/transactions?cursor=f99&limit=100': { body: { items: [], nextCursor: null } },
    });
    renderList();
    fireEvent.click(await screen.findByRole('button', { name: /Próxima página/ }));

    expect(await screen.findByText('Esta página não tem movimentos.')).toBeTruthy();
    expect(screen.queryByText('Sem transações.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Primeira página/ }));
    expect(await screen.findByText('Prestação futura 0')).toBeTruthy();
  });
});

describe('UI-008: debit selector beyond the 200 most recent expenses', () => {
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
    promoEndsOn: null,
    isActive: true,
    billCount: 1,
  };
  const recent = Array.from({ length: 200 }, (_, i) => row(`d${i}`, `Despesa recente ${i}`, '2026-11-20'));
  const old = row('d200', 'Internet de março', '2026-03-05', { amount: '39.900000' });
  const audit = (payments: unknown[] = []) => ({
    currency: 'EUR',
    contracted: '39.900000',
    billed: '39.900000',
    debited: null,
    status: 'PAYMENT_NOT_FOUND',
    notes: [],
    payments,
    alerts: null,
    findings: [],
  });
  const base = {
    'GET /finance/contracts': { body: [contract] },
    'GET /finance/providers': { body: [provider] },
    'GET /finance/categories/flat': { body: [] },
    'GET /people': { body: [] },
    'GET /finance/contracts/c1/history': { body: { items: [], nextCursor: null } },
    'GET /finance/contracts/c1/bills': {
      body: { items: [{ id: 'b1', periodEnd: '2026-03-31', totalAmount: '39.900000', currency: 'EUR' }], nextCursor: null },
    },
    'GET /finance/bills/b1/settlement': { body: { billId: 'b1', currency: 'EUR', pending: '0.000000', adjustments: [] } },
    'POST /finance/bills/b1/payments': { status: 201, body: {} },
  };

  const openBill = async () => {
    renderWithClient(<ContractsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Conferir cobranças' }));
    await screen.findByRole('option', { name: /31\/03\/2026/ });
    fireEvent.change(screen.getByLabelText('Com fatura'), { target: { value: 'b1' } });
    return screen.findByLabelText<HTMLSelectElement>('Ligar um débito a esta fatura');
  };
  const linkButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Ligar débito' });
  const posts = (calls: FetchCall[]) => calls.filter((c) => c.method === 'POST' && c.path === '/finance/bills/b1/payments');

  it('reaches an expense older than the 200 most recent and links exactly that one', async () => {
    const calls = mockApi({
      ...base,
      'GET /finance/bills/b1/audit': { body: audit() },
      'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200': {
        body: { items: recent, nextCursor: 'd199' },
      },
      'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200&cursor=d199': {
        body: { items: [old], nextCursor: null },
      },
    });
    await openBill();
    await screen.findByRole('option', { name: /Despesa recente 0/ });
    expect(screen.queryByRole('option', { name: /Internet de março/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Próxima página/ }));
    await screen.findByRole('option', { name: /Internet de março/ });
    expect(gets(calls)).toContain('/finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200&cursor=d199');

    fireEvent.change(screen.getByLabelText('Ligar um débito a esta fatura'), { target: { value: 'd200' } });
    fireEvent.click(linkButton());

    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0]!.body).toEqual({ transactionId: 'd200' });
  });

  it('finds that expense by searching and links it', async () => {
    const calls = mockApi({
      ...base,
      'GET /finance/bills/b1/audit': { body: audit() },
      'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200': {
        body: { items: recent, nextCursor: 'd199' },
      },
      'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200&search=mar%C3%A7o': {
        body: { items: [old], nextCursor: null },
      },
    });
    await openBill();
    await screen.findByRole('option', { name: /Despesa recente 0/ });

    fireEvent.change(screen.getByRole('searchbox', { name: 'Pesquisar débitos' }), { target: { value: 'março' } });
    await screen.findByRole('option', { name: /Internet de março/ });
    expect(screen.queryByRole('option', { name: /Despesa recente 0/ })).toBeNull();
    expect(gets(calls).at(-1)).toBe('/finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200&search=mar%C3%A7o');

    fireEvent.change(screen.getByLabelText('Ligar um débito a esta fatura'), { target: { value: 'd200' } });
    fireEvent.click(linkButton());
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0]!.body).toEqual({ transactionId: 'd200' });
  });

  it('changing page or search clears the choice: nothing hidden can be linked', async () => {
    const calls = mockApi({
      ...base,
      'GET /finance/bills/b1/audit': { body: audit() },
      'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200': {
        body: { items: recent, nextCursor: 'd199' },
      },
      'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200&cursor=d199': {
        body: { items: [old], nextCursor: null },
      },
      'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200&search=Despesa': {
        body: { items: recent.slice(0, 3), nextCursor: null },
      },
    });
    const select = await openBill();
    await screen.findByRole('option', { name: /Despesa recente 5 ·/ });

    fireEvent.change(select, { target: { value: 'd5' } });
    expect(linkButton().disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /Próxima página/ }));
    await screen.findByRole('option', { name: /Internet de março/ });
    expect(screen.getByLabelText<HTMLSelectElement>('Ligar um débito a esta fatura').value).toBe('');
    expect(linkButton().disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Ligar um débito a esta fatura'), { target: { value: 'd200' } });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Pesquisar débitos' }), { target: { value: 'Despesa' } });
    await screen.findByRole('option', { name: /Despesa recente 2 ·/ });
    expect(screen.getByLabelText<HTMLSelectElement>('Ligar um débito a esta fatura').value).toBe('');
    expect(linkButton().disabled).toBe(true);
    fireEvent.click(linkButton());
    expect(posts(calls)).toHaveLength(0);
  });

  it('a chosen debit that leaves the list (linked meanwhile) is not sent', async () => {
    let auditCalls = 0;
    const calls = mockApi({
      ...base,
      // First read: d9 linked. After unlinking it, another tab had linked d5 meanwhile.
      'GET /finance/bills/b1/audit': () => {
        auditCalls += 1;
        const p = (id: string) => ({
          transactionId: id,
          date: '2026-11-20',
          description: `Despesa recente ${id.slice(1)}`,
          amount: '10.000000',
          debitTotal: '10.000000',
          accounts: ['Conta Ficticia'],
        });
        return { body: audit(auditCalls === 1 ? [p('d9')] : [p('d5')]) };
      },
      'DELETE /finance/bills/b1/payments/d9': { status: 204 },
      'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200': { body: { items: recent, nextCursor: null } },
    });
    const select = await openBill();
    await screen.findByRole('option', { name: /Despesa recente 5 ·/ });
    fireEvent.change(select, { target: { value: 'd5' } });

    fireEvent.click(screen.getByRole('button', { name: 'Desligar' }));
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'engano' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar desligação' }));
    await waitFor(() => expect(auditCalls).toBe(2));
    await waitFor(() => expect(screen.queryByRole('option', { name: /Despesa recente 5 ·/ })).toBeNull());

    expect(screen.getByLabelText<HTMLSelectElement>('Ligar um débito a esta fatura').value).toBe('');
    expect(linkButton().disabled).toBe(true);
    fireEvent.click(linkButton());
    expect(posts(calls)).toHaveLength(0);
  });

  it('unlinking a payment asks for a reason and sends it (FIN-27)', async () => {
    const calls = mockApi({
      ...base,
      'GET /finance/bills/b1/audit': {
        body: audit([
          {
            transactionId: 'd9',
            date: '2026-11-20',
            description: 'Despesa recente 9',
            amount: '10.000000',
            debitTotal: '10.000000',
            accounts: ['Conta Ficticia'],
          },
        ]),
      },
      'DELETE /finance/bills/b1/payments/d9': { status: 204 },
      'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200': { body: { items: recent, nextCursor: null } },
    });
    await openBill();
    fireEvent.click(await screen.findByRole('button', { name: 'Desligar' }));
    const confirm = screen.getByRole<HTMLButtonElement>('button', { name: 'Confirmar desligação' });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'engano' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(calls.find((c) => c.method === 'DELETE')?.body).toEqual({ reason: 'engano' }));
  });

  it('a page with no debit in the contract currency says so and still offers the next page', async () => {
    mockApi({
      ...base,
      'GET /finance/bills/b1/audit': { body: audit() },
      // The API filters by currency (WEB-05-06): a page with no EUR expense comes back empty, with a next page.
      'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200': {
        body: { items: [], nextCursor: 'd199' },
      },
      'GET /finance/transactions?kind=EXPENSE&currency=EUR&excludeReversals=true&limit=200&cursor=d199': {
        body: { items: [old], nextCursor: null },
      },
    });
    await openBill();

    expect(await screen.findByText(/Nenhum débito em EUR nesta página/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Próxima página/ }));
    expect(await screen.findByRole('option', { name: /Internet de março/ })).toBeTruthy();
    expect(screen.queryByText(/Nenhum débito em EUR nesta página/)).toBeNull();
  });
});
