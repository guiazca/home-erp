// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../test-utils';

// The inline category form opens from a line's selector: focus moves into it, and back to the
// selector when it is cancelled (UI-013).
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
    'GET /accounts': { body: [ACCOUNT] },
    'GET /categories/flat': () => ({ body: flat }),
    'POST /categories': (call: FetchCall) => {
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
    'GET /imports': { body: { items: [], nextCursor: null } },
    'GET /cards': { body: [] },
    'POST /imports': { body: PREVIEW },
    'POST /imports/b-1/confirm': { body: { imported: 3, skipped: 0, errors: [], skippedLines: [] } },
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

describe('import: the inline category form takes the focus (UI-013)', () => {
  it('moves the focus to the parent category field when «Criar nova categoria…» opens it', async () => {
    await openPreview();
    fireEvent.click(screen.getByLabelText('Importar linha 3'));
    fireEvent.change(categorySelect(3), { target: { value: '__nova__' } });
    const parent = screen.getByLabelText('Categoria principal');
    await waitFor(() => expect(document.activeElement).toBe(parent));
  });

  it('moves the focus back to the line selector when the form is cancelled', async () => {
    await openPreview();
    fireEvent.click(screen.getByLabelText('Importar linha 3'));
    categorySelect(3).focus();
    fireEvent.change(categorySelect(3), { target: { value: '__nova__' } });
    const form = screen.getByLabelText('Categoria principal').closest('form') as HTMLFormElement;
    const cancel = within(form).getByRole('button', { name: 'Cancelar' });
    cancel.focus();
    fireEvent.click(cancel);
    await waitFor(() => expect(document.activeElement).toBe(categorySelect(3)));
  });
});
