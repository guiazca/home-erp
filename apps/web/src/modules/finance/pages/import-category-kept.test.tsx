// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';

afterEach(() => {
  cleanup();
});

const ACCOUNT = { id: 'a1', name: 'Conta Teste', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' };
const CATEGORY = { id: 'c1', parentId: 'root', name: 'Compras', path: 'Casa › Compras', type: 'EXPENSE' };
const CATEGORY_2 = { id: 'c2', parentId: 'root', name: 'Saúde', path: 'Casa › Saúde', type: 'EXPENSE' };
const record = (n: number) => ({
  id: `r${n}`,
  lineNumber: n,
  date: '2026-08-15',
  amount: '-700.000000',
  currency: 'EUR',
  description: `Renda ${n}`,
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
  records: [record(2), record(3)],
  summary: { total: 2, exactDuplicates: 0, probableDuplicates: 0, withErrors: 0, importable: 2 },
};

const openPreview = async () => {
  const calls = mockApi({
    'GET /finance/accounts': { body: [ACCOUNT] },
    'GET /finance/categories/flat': { body: [CATEGORY, CATEGORY_2] },
    'GET /finance/imports': { body: [] },
    'GET /finance/cards': { body: [] },
    'POST /finance/imports': { body: PREVIEW },
    'POST /finance/imports/b-1/confirm': { body: { imported: 1, skipped: 0, errors: [], skippedLines: [] } },
  });
  renderWithClient(<ImportPage me={ME} />);
  await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
  fireEvent.change(screen.getByLabelText('Conta'), { target: { value: 'a1' } });
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), {
    target: { files: [new File(['data;descricao;valor\n1;2;3\n'], 'a.csv')] },
  });
  fireEvent.submit((await screen.findByRole('button', { name: 'Analisar ficheiro' })).closest('form')!);
  await screen.findByLabelText('Importar linha 2');
  await screen.findAllByRole('option', { name: 'Casa › Saúde' });
  return calls;
};

const tick = (n: number) => fireEvent.click(screen.getByLabelText(`Importar linha ${n}`));
const categoryOf = (n: number) => screen.getByLabelText<HTMLSelectElement>(`Categoria da linha ${n}`);
const choose = (n: number, id: string) => fireEvent.change(categoryOf(n), { target: { value: id } });
const confirmButton = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Importar \d+ lan/ });
const sent = async (calls: FetchCall[]) => {
  fireEvent.click(confirmButton());
  await waitFor(() => expect(calls.some((c) => c.path === '/finance/imports/b-1/confirm')).toBe(true));
  return (calls.find((c) => c.path === '/finance/imports/b-1/confirm')!.body as { selections: Array<Record<string, unknown>> }).selections;
};

describe('statement import: the chosen category survives untick and re-tick', () => {
  // Both lines start ticked with the suggested category c1.
  it('keeps the category chosen for a line while it is unticked', async () => {
    await openPreview();
    choose(2, 'c2');
    tick(2);
    expect(categoryOf(2).value).toBe('c2');
    expect(categoryOf(2).disabled).toBe(true);
  });

  it('restores the chosen category, not the suggestion, when the line is ticked again', async () => {
    const calls = await openPreview();
    tick(3);
    choose(2, 'c2');
    tick(2);
    tick(2);
    expect(categoryOf(2).value).toBe('c2');
    expect(await sent(calls)).toEqual([{ recordId: 'r2', categoryId: 'c2' }]);
  });

  it('never sends an unticked line to the confirmation', async () => {
    const calls = await openPreview();
    choose(2, 'c2');
    tick(2);
    expect(await sent(calls)).toEqual([{ recordId: 'r3', categoryId: 'c1' }]);
  });
});
