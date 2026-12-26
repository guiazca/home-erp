// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { setHouseholdTimeZone } from '../../../lib/format';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BATCH = {
  id: 'b-1',
  account: 'Conta Teste',
  format: 'CSV',
  adapter: 'generic',
  status: 'PREVIEWED',
  totalRecords: 3,
  duplicateRecords: 0,
  importedRecords: 2,
  createdAt: '2026-11-20T10:00:00.000Z',
  confirmedAt: null,
};
const line = (n: number, destination: unknown) => ({
  id: `r${n}`,
  lineNumber: n,
  date: '2026-11-10',
  amount: '-11.000000',
  currency: 'EUR',
  description: `Linha sintética ${n}`,
  destination,
});

const open = (preview: { status?: number; body: unknown }) => {
  mockApi({
    'GET /finance/accounts': { body: [] },
    'GET /finance/categories/flat': { body: [] },
    'GET /finance/cards': { body: [] },
    'GET /finance/imports': { body: { items: [BATCH], nextCursor: null } },
    'GET /finance/imports/b-1/preview': preview,
  });
  renderWithClient(<ImportPage me={ME} />);
};

describe('import history: date and paging of the lines (WEB-06-20, WEB-06-21)', () => {
  afterEach(() => setHouseholdTimeZone(undefined));

  it('shows the day a batch was made in the household time zone, not the UTC day (WEB-06-20)', async () => {
    setHouseholdTimeZone('America/Sao_Paulo');
    // 01:30 UTC on the 25th is 22:30 on the 24th in São Paulo.
    mockApi({
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/cards': { body: [] },
      'GET /finance/imports': { body: { items: [{ ...BATCH, createdAt: '2026-12-25T01:30:00.000Z' }], nextCursor: null } },
    });
    renderWithClient(<ImportPage me={ME} />);

    const viewLines = await screen.findByRole('button', { name: /Ver linhas/ });
    expect(viewLines.getAttribute('aria-label')).toContain('24/12/2026');
    expect(viewLines.getAttribute('aria-label')).not.toContain('25/12/2026');
  });

  it('keeps the lines of the page on screen while the next page loads (WEB-06-21)', async () => {
    const NOT_IMPORTED = { imported: false, transaction: null };
    let releaseSecondPage!: () => void;
    const secondPageReady = new Promise<void>((resolve) => (releaseSecondPage = resolve));
    mockApi({
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/cards': { body: [] },
      'GET /finance/imports': { body: { items: [BATCH], nextCursor: null } },
      'GET /finance/imports/b-1/preview': (call) =>
        call.path.includes('cursor=p2')
          ? secondPageReady.then(() => ({ body: { account: { currency: 'EUR' }, records: [line(2, NOT_IMPORTED)], nextCursor: null } }))
          : { body: { account: { currency: 'EUR' }, records: [line(1, NOT_IMPORTED)], nextCursor: 'p2' } },
    });
    renderWithClient(<ImportPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: /Ver linhas/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Próxima página →' }));

    // While page 2 is pending, page 1 stays visible: the list must not vanish.
    expect(screen.queryByText(/Linha sintética 1/)).toBeTruthy();
    releaseSecondPage();
    expect(await screen.findByText(/Linha sintética 2/)).toBeTruthy();
  });
});

describe('import history: where each line went (TRC-008)', () => {
  it('opens a batch and shows each destination, with the stored reason of a line not imported', async () => {
    open({
      body: {
        account: { currency: 'EUR' },
        records: [
          line(2, { imported: true, transaction: { id: 't-1', status: 'CLEARED' } }),
          line(3, { imported: true, transaction: { id: 't-2', status: 'CANCELLED' } }),
          line(4, { imported: false, transaction: null }),
          line(5, { imported: false, transaction: null, refusal: { kind: 'REFUSED', reason: { code: 'IMPORT_CATEGORY_REQUIRED' } } }),
          line(6, { imported: false, transaction: null, refusal: { kind: 'SKIPPED', reason: { code: 'IMPORT_REASON_ALREADY_IMPORTED' } } }),
        ],
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: /Ver linhas/ }));
    const list = await screen.findByRole('list', { name: 'Linhas da importação' });
    const [first, second, third, refused, skipped] = [...list.querySelectorAll('li')].map((li) => li.textContent);
    expect(first).toContain('lançamento t-1 (não anulado)');
    expect(second).toContain('lançamento t-2 (anulado)');
    expect(third).toContain('Não importada');
    expect(refused).toContain('Recusada: Escolha uma categoria para esta linha.');
    expect(skipped).toContain('Ignorada: Esta linha já foi importada, por este pedido ou por outro desta importação.');
    expect(screen.getByText(/motivo de uma linha não importada fica guardado/)).toBeTruthy();
  });

  it('shows a failure as a failure, not as a batch without lines', async () => {
    open({ status: 500, body: { title: 'Erro' } });
    fireEvent.click(await screen.findByRole('button', { name: /Ver linhas/ }));
    expect((await screen.findByRole('alert', {}, { timeout: 5000 })).textContent).toContain('Não foi possível carregar');
  });

  it('shows a stored currency cell that is not a code as it is, without converting it', async () => {
    const imported = { imported: false, transaction: null };
    open({
      body: {
        account: { currency: 'EUR' },
        records: [
          { ...line(2, imported), currency: '€' },
          { ...line(3, imported), currency: 'R$' },
        ],
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: /Ver linhas/ }));
    const list = await screen.findByRole('list', { name: 'Linhas da importação' });
    const [first, second] = [...list.querySelectorAll('li')].map((li) => li.textContent);
    expect(first).toContain('-11.000000 €');
    expect(second).toContain('-11.000000 R$');
  });
});

describe('import history and lines pages with a cursor (DE-12)', () => {
  const batch = (n: number) => ({
    ...BATCH,
    id: `b-${n}`,
    account: `Conta ${n}`,
    createdAt: `2026-11-${String(n).padStart(2, '0')}T10:00:00.000Z`,
  });

  it('shows the next page of the history and goes back to the first one', async () => {
    const calls = mockApi({
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/cards': { body: [] },
      'GET /finance/imports': { body: { items: [batch(1)], nextCursor: 'b-1' } },
      'GET /finance/imports?cursor=b-1': { body: { items: [batch(2)], nextCursor: null } },
    });
    renderWithClient(<ImportPage me={ME} />);
    expect(await screen.findByText('Conta 1')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Próxima página →' }));
    expect(await screen.findByText('Conta 2')).toBeTruthy();
    expect(screen.queryByText('Conta 1')).toBeNull();
    expect(calls.map((c) => c.path)).toContain('/finance/imports?cursor=b-1');

    fireEvent.click(screen.getByRole('button', { name: '← Primeira página' }));
    expect(await screen.findByText('Conta 1')).toBeTruthy();
  });

  it('pages the lines of a batch and keeps the first page reachable', async () => {
    const calls = mockApi({
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/cards': { body: [] },
      'GET /finance/imports': { body: { items: [BATCH], nextCursor: null } },
      'GET /finance/imports/b-1/preview': { body: { account: { currency: 'EUR' }, records: [line2(2)], nextCursor: 'r2' } },
      'GET /finance/imports/b-1/preview?cursor=r2': { body: { account: { currency: 'EUR' }, records: [line2(3)], nextCursor: null } },
    });
    renderWithClient(<ImportPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: /Ver linhas/ }));
    const list = await screen.findByRole('list', { name: 'Linhas da importação' });
    expect(list.textContent).toContain('Linha 2');

    fireEvent.click(screen.getByRole('button', { name: 'Próxima página →' }));
    await waitFor(() => expect(screen.getByRole('list', { name: 'Linhas da importação' }).textContent).toContain('Linha 3'));
    expect(calls.map((c) => c.path)).toContain('/finance/imports/b-1/preview?cursor=r2');
    expect(screen.queryByText(/Linha 2 ·/)).toBeNull();
  });
});

const line2 = (n: number) => ({
  id: `r${n}`,
  lineNumber: n,
  date: '2026-11-10',
  amount: '-11.000000',
  currency: 'EUR',
  description: `Linha sintética ${n}`,
  destination: { imported: false, transaction: null },
});

describe('import history paging: controls survive a failed or slow next page (DE-12, review of #177)', () => {
  const batch = (n: number) => ({
    ...BATCH,
    id: `b-${n}`,
    account: `Conta ${n}`,
    createdAt: `2026-11-${String(n).padStart(2, '0')}T10:00:00.000Z`,
  });
  const base = {
    'GET /finance/accounts': { body: [] },
    'GET /finance/categories/flat': { body: [] },
    'GET /finance/cards': { body: [] },
  };

  it('keeps the first-page control when the next page fails, and it works', async () => {
    mockApi({
      ...base,
      'GET /finance/imports': { body: { items: [batch(1)], nextCursor: 'b-1' } },
      'GET /finance/imports?cursor=b-1': { status: 500, body: { title: 'Erro' } },
    });
    renderWithClient(<ImportPage me={ME} />);
    expect(await screen.findByText('Conta 1')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Próxima página →' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Não foi possível carregar as importações anteriores');
    fireEvent.click(screen.getByRole('button', { name: '← Primeira página' }));
    expect(await screen.findByText('Conta 1')).toBeTruthy();
  });

  it('keeps the history and the paging controls, with a loading status, while the next page loads', async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockApi({
      ...base,
      'GET /finance/imports': { body: { items: [batch(1)], nextCursor: 'b-1' } },
    });
    const previous = globalThis.fetch as unknown as (url: string, init?: unknown) => Promise<Response>;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: unknown) => {
        if (url.endsWith('/finance/imports?cursor=b-1')) {
          return held.then(() => new Response(JSON.stringify({ items: [batch(2)], nextCursor: null }), { status: 200 }));
        }
        return previous(url, init);
      }),
    );
    renderWithClient(<ImportPage me={ME} />);
    expect(await screen.findByText('Conta 1')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Próxima página →' }));
    expect(await screen.findByText(/A carregar as importações anteriores/)).toBeTruthy();
    expect(screen.getByText('Conta 1')).toBeTruthy();
    expect(screen.getByRole('button', { name: '← Primeira página' })).toBeTruthy();

    release();
    expect(await screen.findByText('Conta 2')).toBeTruthy();
  });

  it('a cursor that no longer exists goes back to the first page with a notice, not to an empty history', async () => {
    const calls = mockApi({
      ...base,
      'GET /finance/imports': { body: { items: [batch(1)], nextCursor: 'b-gone' } },
      'GET /finance/imports?cursor=b-gone': { body: { items: [], nextCursor: null } },
    });
    renderWithClient(<ImportPage me={ME} />);
    expect(await screen.findByText('Conta 1')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Próxima página →' }));
    expect(await screen.findByText(/já não existe; a mostrar a primeira página/)).toBeTruthy();
    expect(await screen.findByText('Conta 1')).toBeTruthy();
    expect(calls.filter((c) => c.path === '/finance/imports').length).toBeGreaterThanOrEqual(2);
  });

  it('a line cursor that no longer exists restarts the lines of the batch with a notice', async () => {
    mockApi({
      ...base,
      'GET /finance/imports': { body: { items: [BATCH], nextCursor: null } },
      'GET /finance/imports/b-1/preview': { body: { account: { currency: 'EUR' }, records: [line2(2)], nextCursor: 'r-gone' } },
      'GET /finance/imports/b-1/preview?cursor=r-gone': { body: { account: { currency: 'EUR' }, records: [], nextCursor: null } },
    });
    renderWithClient(<ImportPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: /Ver linhas/ }));
    await screen.findByRole('list', { name: 'Linhas da importação' });

    fireEvent.click(screen.getByRole('button', { name: 'Próxima página →' }));
    await waitFor(() => expect(screen.getByText(/já não existe; a mostrar a primeira página/)).toBeTruthy());
    expect(screen.getByRole('list', { name: 'Linhas da importação' }).textContent).toContain('Linha 2');
  });
});
