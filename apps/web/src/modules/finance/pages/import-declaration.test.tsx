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
const CATEGORY = { id: 'c1', parentId: 'root', name: 'Compras', path: 'Casa › Compras', type: 'EXPENSE' };
const record = (n: number, verdict: string) => ({
  id: `r${n}`,
  lineNumber: n,
  date: '2026-08-15',
  amount: '-700.000000',
  currency: 'EUR',
  description: `Renda ${n}`,
  externalId: null,
  verdict,
  // The server says which lines need a declaration (declaration-rule.ts); mirrors EXACT here.
  declarationRequired: verdict === 'EXACT',
  duplicateReason: verdict === 'NEW' ? null : 'Parece repetida.',
  duplicateOfId: null,
  errors: [],
  suggestedCategoryId: 'c1',
});
const PREVIEW = {
  batchId: 'b-1',
  headers: [],
  warnings: [],
  records: [record(2, 'EXACT'), record(3, 'PROBABLE')],
  summary: { total: 2, exactDuplicates: 1, probableDuplicates: 1, withErrors: 0, importable: 0 },
};

const openPreview = async () => {
  const calls = mockApi({
    'GET /finance/accounts': { body: [ACCOUNT] },
    'GET /finance/categories/flat': { body: [CATEGORY] },
    'GET /finance/imports': { body: { items: [], nextCursor: null } },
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
  await screen.findAllByRole('option', { name: 'Casa › Compras' });
  return calls;
};

const tick = (n: number) => fireEvent.click(screen.getByLabelText(`Importar linha ${n}`));
const choose = (n: number) => fireEvent.change(screen.getByLabelText(`Categoria da linha ${n}`), { target: { value: 'c1' } });
const confirmButton = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Importar \d+ lan/ });
const sent = async (calls: FetchCall[]) => {
  fireEvent.click(confirmButton());
  await waitFor(() => expect(calls.some((c) => c.path === '/finance/imports/b-1/confirm')).toBe(true));
  return (calls.find((c) => c.path === '/finance/imports/b-1/confirm')!.body as { selections: Array<Record<string, unknown>> }).selections;
};
const DECLARATION = /Linha 2: Declaro que esta linha repete uma já importada/;

describe('statement import: the separate-movement declaration is explicit (TRC-006)', () => {
  it('pre-ticks no possible duplicate', async () => {
    await openPreview();
    expect(screen.getByLabelText<HTMLInputElement>('Importar linha 2').checked).toBe(false);
    expect(screen.getByLabelText<HTMLInputElement>('Importar linha 3').checked).toBe(false);
  });

  it('does not send a duplicate on a single tick: the declaration is shown and must be ticked', async () => {
    await openPreview();
    expect(screen.queryByLabelText(DECLARATION)).toBeNull();
    tick(2);
    choose(2);
    expect(screen.getByLabelText<HTMLInputElement>(DECLARATION).checked).toBe(false);
    expect(confirmButton().disabled).toBe(true);
    expect(screen.getByText(/Falta a declaração de outro movimento na linha 2/)).toBeTruthy();
  });

  it('sends the declaration once the person ticked it', async () => {
    const calls = await openPreview();
    tick(2);
    choose(2);
    fireEvent.click(screen.getByLabelText(DECLARATION));
    expect(await sent(calls)).toEqual([{ recordId: 'r2', categoryId: 'c1', separateMovement: true }]);
  });

  it('forgets the declaration when the line is unticked', async () => {
    await openPreview();
    tick(2);
    fireEvent.click(screen.getByLabelText(DECLARATION));
    tick(2);
    tick(2);
    expect(screen.getByLabelText<HTMLInputElement>(DECLARATION).checked).toBe(false);
  });
});

describe('statement import: a possible duplicate needs a declaration (IMP-010)', () => {
  it('warns that ticking it needs the declaration, and that the screen does not link it', async () => {
    const calls = await openPreview();
    const row = screen.getByLabelText('Importar linha 3').closest('tr')!;
    expect(row.textContent).toContain('Marcar esta linha exige declarar que é outro movimento');
    expect(row.textContent).toContain('Nenhum movimento registado é sugerido para esta linha');
    expect(screen.getByLabelText('Importar linha 2').closest('tr')!.textContent).not.toContain('exige declarar');
    tick(3);
    choose(3);
    expect(await sent(calls)).toEqual([{ recordId: 'r3', categoryId: 'c1' }]);
  });
});

describe('the declaration comes from the server, not from the verdict (WEB-06-05)', () => {
  it('asks for a declaration on a line the server marks as needing one, whatever its verdict', async () => {
    const calls = mockApi({
      'GET /finance/accounts': { body: [ACCOUNT] },
      'GET /finance/categories/flat': { body: [CATEGORY] },
      'GET /finance/imports': { body: { items: [], nextCursor: null } },
      'GET /finance/cards': { body: [] },
      'POST /finance/imports': {
        body: { ...PREVIEW, records: [{ ...record(2, 'NEW'), declarationRequired: true }], summary: { ...PREVIEW.summary, total: 1 } },
      },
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
    await screen.findAllByRole('option', { name: 'Casa › Compras' });

    tick(2);
    choose(2);

    expect(await screen.findByLabelText(DECLARATION)).toBeTruthy();
    expect(confirmButton().disabled).toBe(true);
    expect(calls.some((c) => c.path === '/finance/imports/b-1/confirm')).toBe(false);
  });
});
