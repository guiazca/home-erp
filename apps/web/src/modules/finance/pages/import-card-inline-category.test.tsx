// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BANK = { id: 'a1', name: 'Conta Teste', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' };
const CARD = { id: 'a2', name: 'Cartão Teste', kind: 'LIABILITY', type: 'CREDIT_CARD', currency: 'EUR', status: 'ACTIVE' };
const CATEGORIES = [
  { id: 'root', parentId: null, name: 'Casa', path: 'Casa', type: 'EXPENSE' },
  { id: 'rootIn', parentId: null, name: 'Rendimentos', path: 'Rendimentos', type: 'INCOME' },
  { id: 'out', parentId: 'root', name: 'Compras', path: 'Casa › Compras', type: 'EXPENSE' },
  { id: 'in', parentId: 'rootIn', name: 'Reembolsos', path: 'Rendimentos › Reembolsos', type: 'INCOME' },
];
const NEW = '__nova__';

const record = (extra: Record<string, unknown>) => ({
  id: 'r2',
  lineNumber: 2,
  date: '2026-08-15',
  amount: '-30.000000',
  currency: 'EUR',
  description: 'Movimento sintético',
  externalId: null,
  verdict: 'NEW',
  duplicateReason: null,
  duplicateOfId: null,
  errors: [],
  suggestedCategoryId: null,
  ...extra,
});

/**
 * Servidor falso: as categorias persistem entre pedidos. O `gate`, se dado,
 * segura a resposta de `POST /finance/categories` até o teste a libertar.
 */
const open = (account: typeof BANK, line: Record<string, unknown>, gate?: Promise<void>) => {
  let flat = [...CATEGORIES];
  let seq = 0;
  return mockApi({
    'GET /finance/accounts': { body: account.id === 'a2' ? [account, BANK] : [account] },
    'GET /finance/categories/flat': () => ({ body: flat }),
    'POST /finance/categories': async (call: FetchCall) => {
      if (gate) await gate;
      const body = call.body as { name: string; type: string; parentId?: string };
      const parent = flat.find((c) => c.id === body.parentId);
      const row = {
        id: `new-${++seq}`,
        parentId: body.parentId ?? null,
        name: body.name,
        type: body.type,
        path: parent ? `${parent.name} › ${body.name}` : body.name,
      };
      flat = [...flat, row];
      return { status: 201, body: row };
    },
    'GET /finance/cards': { body: account.id === 'a2' ? [{ id: 'card-1', accountId: 'a2', currency: 'EUR' }] : [] },
    'GET /finance/imports': { body: { items: [], nextCursor: null } },
    'POST /finance/imports': {
      body: {
        batchId: 'b-1',
        headers: [],
        warnings: [],
        records: [record(line)],
        summary: { total: 1, exactDuplicates: 0, probableDuplicates: 0, withErrors: 0, importable: 1 },
      },
    },
    'POST /finance/imports/b-1/confirm': { body: { imported: 1, skipped: 0, errors: [], skippedLines: [] } },
  });
};

const preview = async (account: typeof BANK) => {
  renderWithClient(<ImportPage me={ME} />);
  await screen.findByRole('option', { name: `${account.name} (EUR)` });
  fireEvent.change(screen.getByLabelText('Conta'), { target: { value: account.id } });
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), {
    target: { files: [new File(['data;descricao;valor\n1;2;3\n'], 'a.csv')] },
  });
  fireEvent.submit((await screen.findByRole('button', { name: 'Analisar ficheiro' })).closest('form')!);
  await screen.findByText('3. Rever antes de gravar');
};

const confirmButton = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Importar \d+ lan/ });
const createCategory = (name: string, parent: string) => {
  fireEvent.change(screen.getByLabelText('Nome da nova categoria'), { target: { value: name } });
  fireEvent.change(screen.getByLabelText('Categoria principal'), { target: { value: parent } });
  fireEvent.click(screen.getByRole('button', { name: 'Criar categoria' }));
};
const categoryPosts = (calls: FetchCall[]) => calls.filter((c) => c.method === 'POST' && c.path === '/finance/categories').length;
const categoryReloads = (calls: FetchCall[]) => calls.filter((c) => c.method === 'GET' && c.path === '/finance/categories/flat').length;

describe('import: creating a category from a card line', () => {
  it('offers creating a refund category in the card line, and selects it there', async () => {
    const calls = open(CARD, record({ amount: '12.000000', cardCredit: { suggestion: null, existingPayment: null } }));
    await preview(CARD);
    fireEvent.change(await screen.findByLabelText('O que é a linha 2'), { target: { value: 'REFUND' } });
    fireEvent.change(screen.getByLabelText('Categoria da linha 2'), { target: { value: NEW } });
    createCategory('Estornos', 'rootIn');

    await waitFor(() => expect(screen.getByLabelText<HTMLSelectElement>('Categoria da linha 2').value).toBe('new-1'));
    expect(calls.find((c) => c.method === 'POST' && c.path === '/finance/categories')!.body).toEqual({
      name: 'Estornos',
      type: 'INCOME',
      parentId: 'rootIn',
    });
    await waitFor(() => expect(confirmButton().disabled).toBe(false));
    fireEvent.click(confirmButton());
    await waitFor(() => expect(calls.some((c) => c.path === '/finance/imports/b-1/confirm')).toBe(true));
    const sent = (calls.find((c) => c.path === '/finance/imports/b-1/confirm')!.body as { selections: unknown[] }).selections;
    expect(sent).toEqual([{ recordId: 'r2', cardLine: 'REFUND', categoryId: 'new-1' }]);
  });

  it('does not select a category created while the card line is set to ignore', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const calls = open(CARD, record({ amount: '12.000000', cardCredit: { suggestion: null, existingPayment: null } }), gate);
    await preview(CARD);
    fireEvent.change(await screen.findByLabelText('O que é a linha 2'), { target: { value: 'REFUND' } });
    fireEvent.change(screen.getByLabelText('Categoria da linha 2'), { target: { value: NEW } });
    createCategory('Estornos', 'rootIn');
    // Ignored while the request is pending.
    fireEvent.change(screen.getByLabelText('O que é a linha 2'), { target: { value: '' } });
    const reloadsBefore = categoryReloads(calls);
    release();
    await waitFor(() => expect(categoryReloads(calls)).toBeGreaterThan(reloadsBefore));

    fireEvent.change(await screen.findByLabelText('O que é a linha 2'), { target: { value: 'REFUND' } });
    expect(screen.getByLabelText<HTMLSelectElement>('Categoria da linha 2').value).toBe('');
    expect(confirmButton().disabled).toBe(true);
  });
});

describe('import: creating a category while a bank line is unticked', () => {
  it('does not select a category created while its line is unticked, and ticking again keeps it empty', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const calls = open(BANK, record({}), gate);
    await preview(BANK);
    fireEvent.click(screen.getByLabelText('Importar linha 2'));
    fireEvent.change(screen.getByLabelText('Categoria da linha 2'), { target: { value: NEW } });
    createCategory('Extra', 'root');
    // Unticked while the request is pending.
    fireEvent.click(screen.getByLabelText('Importar linha 2'));
    const reloadsBefore = categoryReloads(calls);
    release();
    await waitFor(() => expect(categoryReloads(calls)).toBeGreaterThan(reloadsBefore));
    expect(categoryPosts(calls)).toBe(1);

    expect(screen.getByLabelText<HTMLInputElement>('Importar linha 2').checked).toBe(false);
    expect(screen.queryByLabelText('Nome da nova categoria')).toBeNull();
    fireEvent.click(screen.getByLabelText('Importar linha 2'));
    expect(screen.getByLabelText<HTMLSelectElement>('Categoria da linha 2').value).toBe('');
    expect(confirmButton().disabled).toBe(true);
  });
});
