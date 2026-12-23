// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Regression (QA 1.2, D7): without an account, «Analisar ficheiro» was sent anyway and the
// person got «Valor inválido». The account is required before anything is analysed.
describe('statement import without an account', () => {
  it('does not send the analysis and says which field is missing', async () => {
    const calls = mockApi({
      'GET /finance/accounts': {
        body: [{ id: 'a1', name: 'Conta Teste', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' }],
      },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/imports': { body: { items: [], nextCursor: null } },
      'GET /finance/cards': { body: [] },
      'POST /finance/imports': { status: 400, body: { title: 'Valor inválido', status: 400 } },
    });
    renderWithClient(<ImportPage me={ME} />);
    await screen.findByRole('option', { name: 'Conta Teste (EUR)' });

    // The file input is disabled until an account is chosen; the change below skips that on purpose.
    fireEvent.change(screen.getByLabelText('Ficheiro CSV'), {
      target: { files: [new File(['data;descricao;valor\n15/08/2026;Compra E;-1,00\n'], 'sem-conta.csv')] },
    });
    const analyse = await screen.findByRole('button', { name: 'Analisar ficheiro' });

    expect(screen.getByText('Escolha a conta do extrato.')).toBeTruthy();
    expect((analyse as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(analyse.closest('form')!);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/imports')).toBe(false));
    expect(screen.queryByText('Valor inválido')).toBeNull();
  });
});
