// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BenefitImport } from './BenefitImport';
import { ME, mockApi, withDataRouter } from '../../../test-utils';
import type { BenefitCard } from '../../../lib/benefits';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const card = { id: 'c1', name: 'Refeição A', currency: 'EUR' } as unknown as BenefitCard;

const csv = 'Data;Descrição;Valor\n2026-12-01;Compra Fictícia;-25,00\n';

const preview = {
  batchId: 'b1',
  physicalLines: 2,
  skippedLines: [],
  warnings: [],
  records: [
    {
      id: 'r1',
      lineNumber: 2,
      date: '2026-12-01',
      amount: '-25.00',
      description: 'Compra Fictícia',
      verdict: 'NEW',
      duplicateReason: null,
      errors: [],
      suggestedCategoryId: null,
    },
  ],
};

describe('cached categories in the benefit import (#135)', () => {
  it('keeps the category choices on screen but warns when refreshing them failed', async () => {
    let fail = false;
    const food = { id: 'cat1', type: 'EXPENSE', parentId: 'p1', path: 'Alimentação' };
    mockApi({
      'GET /finance/categories/flat': () => (fail ? { status: 500, body: { title: 'Erro interno', status: 500 } } : { body: [food] }),
      'POST /finance/imports': { body: preview },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      withDataRouter(
        <QueryClientProvider client={client}>
          <BenefitImport me={ME} card={card} movements={[]} onClose={() => {}} />
        </QueryClientProvider>,
      ),
    );

    fireEvent.change(document.querySelector<HTMLInputElement>('#bi-file')!, {
      target: { files: [new File([csv], 'extrato.csv', { type: 'text/csv' })] },
    });
    // The file is read asynchronously: wait for its columns, then map them by hand.
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'Descrição' }).length).toBeGreaterThan(0));
    fireEvent.change(screen.getByLabelText('Coluna da data'), { target: { value: 'Data' } });
    fireEvent.change(screen.getByLabelText('Coluna da descrição'), { target: { value: 'Descrição' } });
    fireEvent.change(screen.getByLabelText('Coluna do valor'), { target: { value: 'Valor' } });
    // jsdom does not expose the chosen file to constraint validation, so submit the form directly.
    fireEvent.submit(document.querySelector<HTMLInputElement>('#bi-file')!.closest('form')!);

    expect(await screen.findByRole('combobox', { name: 'Categoria da linha 2' })).toBeTruthy();
    expect(screen.queryByText(/não foi possível atualizá-los/)).toBeNull();

    fail = true;
    await act(() => client.refetchQueries({ queryKey: ['categories'] }));

    expect(await screen.findByText(/não foi possível atualizá-los/)).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Alimentação' })).toBeTruthy();
  });
});
