// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT = { id: 'a1', name: 'Conta Teste', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' };
const GENERIC = 'data;descricao;valor;debito;credito\n15/08/2026;Compra B;-15,79;15,79;\n';
const HISTORY = {
  items: [
    {
      id: 'b1',
      createdAt: '2026-08-15T10:00:00Z',
      account: 'Conta Teste',
      totalRecords: 3,
      duplicateRecords: 0,
      importedRecords: 3,
      status: 'CONFIRMED',
    },
  ],
  nextCursor: null,
};

describe('issue #152: a read-only member sees imports but cannot write them', () => {
  it('shows the past imports and the file lines, but no analyse, reset or import control', async () => {
    mockApi({
      'GET /accounts': { body: [ACCOUNT] },
      'GET /categories/flat': { body: [] },
      'GET /imports': { body: HISTORY },
      'GET /cards': { body: [] },
    });
    renderWithClient(<ImportPage me={ME} />, { ...ME, readOnly: true });

    // A read item: the past import can still be opened to see where its lines went.
    expect(await screen.findByRole('button', { name: /Ver linhas da importação/ })).toBeTruthy();

    fireEvent.change(await screen.findByLabelText('Conta'), { target: { value: 'a1' } });
    fireEvent.change(screen.getByLabelText('Ficheiro CSV'), { target: { files: [new File([GENERIC], 'g.csv')] } });

    expect(await screen.findByRole('heading', { name: /Indicar o que é cada coluna/ })).toBeTruthy();
    expect(screen.getByText(/colunas detetadas/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Analisar ficheiro' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Recomeçar' })).toBeNull();
  });
});
