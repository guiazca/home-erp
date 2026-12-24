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
const PREVIEW = {
  batchId: 'b-1',
  headers: [],
  warnings: [],
  records: [
    {
      id: 'r2',
      lineNumber: 2,
      date: '2026-08-15',
      amount: '-12.340000',
      currency: 'EUR',
      description: 'Supermercado Fictício',
      externalId: null,
      verdict: 'NEW',
      duplicateReason: null,
      duplicateOfId: null,
      errors: [],
      suggestedCategoryId: null,
    },
  ],
  summary: { total: 1, exactDuplicates: 0, probableDuplicates: 0, withErrors: 0, importable: 1 },
};

const open = async () => {
  mockApi({
    'GET /finance/accounts': { body: [ACCOUNT] },
    'GET /finance/categories/flat': { body: [] },
    'GET /finance/imports': { body: { items: [], nextCursor: null } },
    'GET /finance/cards': { body: [] },
    'POST /finance/imports': { body: PREVIEW },
  });
  renderWithClient(<ImportPage me={ME} />);
  await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
};
const toMapping = async () => {
  fireEvent.change(screen.getByLabelText('Conta'), { target: { value: 'a1' } });
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), {
    target: { files: [new File(['data;descricao;valor\n1;2;3\n'], 'a.csv')] },
  });
  await screen.findByRole('button', { name: 'Analisar ficheiro' });
};
const focused = (name: string) => waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name })));

describe('statement import: focus and feedback (UI-025)', () => {
  it('does not take the focus when the page opens', async () => {
    await open();
    expect(document.activeElement).toBe(document.body);
  });

  it('moves the focus to the heading of each new step', async () => {
    await open();
    await toMapping();
    await focused('2. Indicar o que é cada coluna');
    fireEvent.submit(screen.getByRole('button', { name: 'Analisar ficheiro' }).closest('form')!);
    await focused('3. Rever antes de gravar');
    fireEvent.click(screen.getByRole('button', { name: 'Recomeçar' }));
    await focused('1. Escolher conta e ficheiro');
  });

  it('says which lines lack a category while the final button is disabled', async () => {
    await open();
    await toMapping();
    fireEvent.submit(screen.getByRole('button', { name: 'Analisar ficheiro' }).closest('form')!);
    fireEvent.click(await screen.findByLabelText('Importar linha 2'));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Importar 1 / }).disabled).toBe(true);
    expect(screen.getByText(/Falta a categoria na linha 2/)).toBeTruthy();
  });
});
