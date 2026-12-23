// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

// The lines of a past import open below the history table from its «Ver linhas» button: focus must
// move into them, and back to the button when they close (UI-013).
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
  totalRecords: 1,
  duplicateRecords: 0,
  importedRecords: 1,
  createdAt: '2026-11-20T10:00:00.000Z',
  confirmedAt: null,
};

function renderPage() {
  mockApi({
    'GET /finance/accounts': { body: [] },
    'GET /finance/categories/flat': { body: [] },
    'GET /finance/cards': { body: [] },
    'GET /finance/imports': { body: { items: [BATCH], nextCursor: null } },
    'GET /finance/imports/b-1/preview': {
      body: {
        account: { currency: 'EUR' },
        records: [
          {
            id: 'r2',
            lineNumber: 2,
            date: '2026-11-10',
            amount: '-11.000000',
            currency: 'EUR',
            description: 'Linha sintética 2',
            destination: { imported: true, transaction: { id: 't-1', status: 'CLEARED' } },
          },
        ],
        nextCursor: null,
      },
    },
  });
  renderWithClient(<ImportPage me={ME} />);
}

describe('import history: the lines panel takes the focus (UI-013)', () => {
  it('moves the focus to the lines title after «Ver linhas»', async () => {
    renderPage();
    const trigger = await screen.findByRole('button', { name: /Ver linhas/ });
    trigger.focus();
    fireEvent.click(trigger);
    const title = await screen.findByRole('heading', { name: 'Destino de cada linha', level: 3 });
    await waitFor(() => expect(document.activeElement).toBe(title));
  });

  it('moves the focus back to «Ver linhas» when the lines are closed', async () => {
    renderPage();
    const trigger = await screen.findByRole('button', { name: /Ver linhas/ });
    trigger.focus();
    fireEvent.click(trigger);
    const close = await screen.findByRole('button', { name: 'Fechar linhas' });
    close.focus();
    fireEvent.click(close);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Destino de cada linha' })).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Ver linhas/ }));
  });
});
