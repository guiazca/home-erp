// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT = { id: 'a1', name: 'Conta Teste', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' };
const CATEGORY = { id: 'c1', parentId: 'root', name: 'Compras', path: 'Casa › Compras', type: 'EXPENSE' };
const record = (n: number) => ({
  id: `r${n}`,
  lineNumber: n,
  date: '2026-08-15',
  amount: '-700.000000',
  currency: 'EUR',
  description: `Linha ${n}`,
  externalId: null,
  verdict: 'NEW',
  duplicateReason: null,
  duplicateOfId: null,
  errors: [],
  suggestedCategoryId: 'c1',
});
const PREVIEW = {
  batchId: 'b-1',
  headers: [],
  warnings: [],
  records: [record(2)],
  summary: { total: 1, exactDuplicates: 0, probableDuplicates: 0, withErrors: 0, importable: 1 },
};
const LOST = 'Não foi possível contactar o servidor.';

/** Faz falhar só os pedidos cujo caminho termina em `suffix`, como uma ligação cortada. */
const cutConnection = (suffix: string, afterServer = false) => {
  const answer = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (!String(url).endsWith(suffix)) return answer(url, init);
    if (!afterServer) return Promise.reject(new TypeError('Failed to fetch'));
    // The server records the request; only the answer is lost.
    return answer(url, init).then(() => Promise.reject(new TypeError('Failed to fetch')));
  });
};

const routes = (confirm: { status?: number; body?: unknown } = { body: { imported: 1, skipped: 0, errors: [], skippedLines: [] } }) =>
  mockApi({
    'GET /finance/accounts': { body: [ACCOUNT] },
    'GET /finance/categories/flat': { body: [CATEGORY] },
    'GET /finance/imports': { body: { items: [], nextCursor: null } },
    'GET /finance/cards': { body: [] },
    'POST /finance/imports': { body: PREVIEW },
    'POST /finance/imports/b-1/confirm': confirm,
  });

const upload = async () => {
  renderWithClient(<ImportPage me={ME} />);
  await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
  fireEvent.change(screen.getByLabelText('Conta'), { target: { value: 'a1' } });
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), {
    target: { files: [new File(['data;descricao;valor\n1;2;3\n'], 'a.csv')] },
  });
  fireEvent.submit((await screen.findByRole('button', { name: 'Analisar ficheiro' })).closest('form')!);
};

describe('statement import: communication failures are shown, never as success', () => {
  it('a failed analysis shows the communication error', async () => {
    routes();
    cutConnection('/finance/imports');
    await upload();
    expect((await screen.findByRole('alert')).textContent).toContain(LOST);
  });

  it('a failed confirmation shows the error and does not report an import', async () => {
    routes();
    await upload();
    await screen.findByLabelText('Importar linha 2');
    cutConnection('/confirm');
    fireEvent.click(screen.getByRole('button', { name: /^Importar \d+ lan/ }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(LOST);
    // It may have been recorded: the person must check before repeating.
    expect(alert.textContent).toMatch(/pode já ter sido gravada/);
    expect(screen.queryByText(/Importadas:/)).toBeNull();
  });

  it('a proxy timeout (504 as HTML) on confirmation is shown as uncertain, not as a definitive failure (PRF-004)', async () => {
    routes();
    await upload();
    await screen.findByLabelText('Importar linha 2');
    // The proxy gives up after its own limit; the API may still be recording the lines.
    const answer = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      String(url).endsWith('/confirm')
        ? Promise.resolve(
            new Response('<html><body>504 Gateway Time-out</body></html>', { status: 504, headers: { 'content-type': 'text/html' } }),
          )
        : answer(url, init),
    );
    fireEvent.click(screen.getByRole('button', { name: /^Importar \d+ lan/ }));
    const alert = await screen.findByRole('alert');
    // It may have been recorded: the person must check before repeating.
    expect(alert.textContent).toMatch(/pode já ter sido gravada/);
    expect(screen.queryByText(/Importadas:/)).toBeNull();
  });

  it('when the server recorded the import and the answer was lost, repeating does not import again', async () => {
    const calls = routes();
    await upload();
    await screen.findByLabelText('Importar linha 2');
    cutConnection('/confirm', true);
    fireEvent.click(screen.getByRole('button', { name: /^Importar \d+ lan/ }));
    await screen.findByRole('alert');
    // The repeat reaches a batch the server already confirmed: it is refused, not booked again.
    vi.unstubAllGlobals();
    routes({ status: 400, body: { title: 'Pedido inválido', detail: 'Esta importação já foi confirmada.', status: 400 } });
    fireEvent.click(screen.getByRole('button', { name: /^Importar \d+ lan/ }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Esta importação já foi confirmada.'));
    expect(screen.queryByText(/Importadas:/)).toBeNull();
    expect(calls.filter((c) => c.path === '/finance/imports/b-1/confirm').length).toBeGreaterThanOrEqual(1);
  });
});
