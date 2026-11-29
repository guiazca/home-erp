// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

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
    'GET /accounts': { body: [] },
    'GET /categories/flat': { body: [] },
    'GET /cards': { body: [] },
    'GET /imports': { body: [BATCH] },
    'GET /imports/b-1/preview': preview,
  });
  renderWithClient(<ImportPage me={ME} />);
};

describe('import history: where each line went (TRC-008)', () => {
  it('opens a batch and shows each destination, saying that reasons are not stored', async () => {
    open({
      body: {
        account: { currency: 'EUR' },
        records: [
          line(2, { imported: true, transaction: { id: 't-1', status: 'CLEARED' } }),
          line(3, { imported: true, transaction: { id: 't-2', status: 'CANCELLED' } }),
          line(4, { imported: false, transaction: null }),
        ],
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: /Ver linhas/ }));
    const list = await screen.findByRole('list', { name: 'Linhas da importação' });
    const [first, second, third] = [...list.querySelectorAll('li')].map((li) => li.textContent);
    expect(first).toContain('lançamento t-1 (não anulado)');
    expect(second).toContain('lançamento t-2 (anulado)');
    expect(third).toContain('Não importada');
    expect(screen.getByText(/não fica guardado/)).toBeTruthy();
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
