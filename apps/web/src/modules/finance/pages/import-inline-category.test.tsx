// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT = { id: 'a1', name: 'Conta Teste', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' };
const ROOT_EXPENSE = { id: 'root', parentId: null, name: 'Casa', path: 'Casa', type: 'EXPENSE' };
const ROOT_INCOME = { id: 'rootI', parentId: null, name: 'Salário', path: 'Salário', type: 'INCOME' };
const COMPRAS = { id: 'c1', parentId: 'root', name: 'Compras', path: 'Casa / Compras', type: 'EXPENSE' };

const record = (n: number, amount: string, suggestedCategoryId: string | null) => ({
  id: `r${n}`,
  lineNumber: n,
  date: '2026-08-15',
  amount,
  currency: 'EUR',
  description: `Movimento ${n}`,
  externalId: null,
  verdict: 'NEW',
  duplicateReason: null,
  duplicateOfId: null,
  errors: [],
  suggestedCategoryId,
});
const PREVIEW = {
  batchId: 'b-1',
  headers: [],
  warnings: [],
  records: [record(2, '-700.000000', 'c1'), record(3, '-40.000000', null), record(4, '900.000000', null), record(5, '150.000000', null)],
  summary: { total: 4, exactDuplicates: 0, probableDuplicates: 0, withErrors: 0, importable: 4 },
};

/** Servidor falso com categorias que persistem entre pedidos, como no servidor real. */
const openPreview = async (createStatus = 201) => {
  let flat = [ROOT_EXPENSE, ROOT_INCOME, COMPRAS];
  let seq = 0;
  const calls = mockApi({
    'GET /finance/accounts': { body: [ACCOUNT] },
    'GET /finance/categories/flat': () => ({ body: flat }),
    'POST /finance/categories': (call: FetchCall) => {
      if (createStatus !== 201) return { status: createStatus, body: { title: 'Nome inválido.', status: createStatus } };
      const body = call.body as { name: string; type: string; parentId?: string };
      const parent = flat.find((c) => c.id === body.parentId);
      const row = {
        id: `new-${++seq}`,
        parentId: body.parentId ?? null,
        name: body.name,
        type: body.type,
        path: parent ? `${parent.name} / ${body.name}` : body.name,
      };
      flat = [...flat, row];
      return { status: 201, body: row };
    },
    'GET /finance/imports': { body: { items: [], nextCursor: null } },
    'GET /finance/cards': { body: [] },
    'POST /finance/imports': { body: PREVIEW },
    'POST /finance/imports/b-1/confirm': { body: { imported: 3, skipped: 0, errors: [], skippedLines: [] } },
  });
  renderWithClient(<ImportPage me={ME} />);
  await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
  fireEvent.change(screen.getByLabelText('Conta'), { target: { value: 'a1' } });
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), {
    target: { files: [new File(['data;descricao;valor\n1;2;3\n'], 'a.csv')] },
  });
  fireEvent.submit((await screen.findByRole('button', { name: 'Analisar ficheiro' })).closest('form')!);
  await screen.findByLabelText('Categoria da linha 4');
  return calls;
};

const categorySelect = (n: number) => screen.getByLabelText<HTMLSelectElement>(`Categoria da linha ${n}`);
const optionNames = (n: number) => Array.from(categorySelect(n).options).map((o) => o.textContent);
const openNewCategory = (n: number) => {
  fireEvent.click(screen.getByLabelText(`Importar linha ${n}`));
  fireEvent.change(categorySelect(n), { target: { value: '__nova__' } });
};

describe('import: creating a category from the preview', () => {
  it('offers «Criar nova categoria» in the selector of each line', async () => {
    await openPreview();
    expect(optionNames(3)).toContain('Criar nova categoria…');
  });

  it('creates a subcategory of the line movement type, selects it and makes it available in the other lines', async () => {
    const calls = await openPreview();
    openNewCategory(4);
    fireEvent.change(screen.getByLabelText('Nome da nova categoria'), { target: { value: 'Freelance' } });

    // Income line: only the main income categories are offered as parents.
    const parents = Array.from(screen.getByLabelText<HTMLSelectElement>('Categoria principal').options).map((o) => o.textContent);
    expect(parents).toContain('Salário');
    expect(parents).not.toContain('Casa');

    fireEvent.change(screen.getByLabelText('Categoria principal'), { target: { value: 'rootI' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar categoria' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/categories')).toBe(true));
    expect(calls.find((c) => c.method === 'POST' && c.path === '/finance/categories')!.body).toEqual({
      name: 'Freelance',
      type: 'INCOME',
      parentId: 'rootI',
    });
    await waitFor(() => expect(categorySelect(4).value).toBe('new-1'));
    expect(screen.queryByLabelText('Nome da nova categoria')).toBeNull();
    // Available at once in the other lines of the same type, and not in the expense lines.
    expect(optionNames(5)).toContain('Salário / Freelance');
    expect(optionNames(3)).not.toContain('Salário / Freelance');
  });

  it('creates a main category and its subcategory in one go, keeping the choices already made', async () => {
    const calls = await openPreview();
    openNewCategory(3);
    fireEvent.change(screen.getByLabelText('Categoria principal'), { target: { value: '__nova_principal__' } });
    fireEvent.change(screen.getByLabelText('Nome da categoria principal'), { target: { value: 'Viagens' } });
    fireEvent.change(screen.getByLabelText('Nome da nova categoria'), { target: { value: 'Hotel' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar categoria' }));

    await waitFor(() => expect(categorySelect(3).value).toBe('new-2'));
    const posts = calls.filter((c) => c.method === 'POST' && c.path === '/finance/categories');
    expect(posts.map((c) => c.body)).toEqual([
      { name: 'Viagens', type: 'EXPENSE' },
      { name: 'Hotel', type: 'EXPENSE', parentId: 'new-1' },
    ]);
    // The choice made on line 2 is kept.
    expect(categorySelect(2).value).toBe('c1');
    // Another expense line (line 2) gets it at once.
    expect(optionNames(2)).toContain('Viagens / Hotel');
  });

  it('keeps the form open and selects nothing when the server refuses the category', async () => {
    await openPreview(422);
    openNewCategory(3);
    fireEvent.change(screen.getByLabelText('Categoria principal'), { target: { value: 'root' } });
    fireEvent.change(screen.getByLabelText('Nome da nova categoria'), { target: { value: 'X' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar categoria' }));

    await waitFor(() => expect(screen.getByText('Nome inválido.')).toBeTruthy());
    expect(screen.getByLabelText('Nome da nova categoria')).toBeTruthy();
    expect(categorySelect(3).value).toBe('');
  });

  it('does not create a category without a name', async () => {
    const calls = await openPreview();
    openNewCategory(3);
    fireEvent.change(screen.getByLabelText('Categoria principal'), { target: { value: 'root' } });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Criar categoria' }).disabled).toBe(true);
    expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/categories')).toBe(false);
  });
});
