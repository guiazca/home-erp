// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT = { id: 'a1', name: 'Conta Real', kind: 'ASSET', type: 'CHECKING', currency: 'BRL', status: 'ACTIVE' };

describe('import preview of a file without a currency column (FIN-052)', () => {
  it('shows the lines in the currency of the chosen account, not in euros', async () => {
    mockApi({
      'GET /finance/accounts': { body: [ACCOUNT] },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/imports': { body: { items: [], nextCursor: null } },
      'GET /finance/cards': { body: [] },
      'POST /finance/imports': {
        body: {
          batchId: 'b-1',
          headers: [],
          warnings: [],
          records: [
            {
              id: 'r1',
              lineNumber: 2,
              date: '2026-08-15',
              amount: '-40.000000',
              currency: null,
              description: 'Movimento ficticio',
              externalId: null,
              verdict: 'NEW',
              duplicateReason: null,
              duplicateOfId: null,
              errors: [],
              suggestedCategoryId: null,
            },
          ],
          summary: { total: 1, exactDuplicates: 0, probableDuplicates: 0, withErrors: 0, importable: 1 },
        },
      },
    });
    renderWithClient(<ImportPage me={ME} />);
    await screen.findByRole('option', { name: 'Conta Real (BRL)' });
    fireEvent.change(screen.getByLabelText('Conta'), { target: { value: 'a1' } });
    fireEvent.change(screen.getByLabelText('Ficheiro CSV'), {
      target: { files: [new File(['data;descricao;valor\n1;2;3\n'], 'a.csv')] },
    });
    fireEvent.submit((await screen.findByRole('button', { name: 'Analisar ficheiro' })).closest('form')!);

    const row = (await screen.findByText('Movimento ficticio')).closest('tr')!;
    expect(row.textContent).toContain('R$');
    expect(row.textContent).not.toContain('€');
  });
});
