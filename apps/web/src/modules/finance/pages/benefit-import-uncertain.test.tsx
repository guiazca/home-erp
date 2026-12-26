// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { BenefitImport } from './BenefitImport';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { BenefitCard } from '../../../lib/benefits';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const card = { id: 'c1', name: 'Refeição A', currency: 'EUR' } as unknown as BenefitCard;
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

/** Reads the file, maps its columns, chooses the category and returns the «import» button. */
async function ready(routes: Parameters<typeof mockApi>[0]) {
  const calls = mockApi({
    'GET /finance/categories/flat': { body: [{ id: 'cat1', type: 'EXPENSE', parentId: 'p1', path: 'Alimentação' }] },
    'POST /finance/imports': { body: preview },
    ...routes,
  });
  renderWithClient(<BenefitImport me={ME} card={card} movements={[]} onClose={() => {}} />);
  fireEvent.change(document.querySelector<HTMLInputElement>('#bi-file')!, {
    target: { files: [new File(['Data;Descrição;Valor\n2026-12-01;Compra Fictícia;-25,00\n'], 'extrato.csv')] },
  });
  await waitFor(() => expect(screen.getAllByRole('option', { name: 'Descrição' }).length).toBeGreaterThan(0));
  fireEvent.change(screen.getByLabelText('Coluna da data'), { target: { value: 'Data' } });
  fireEvent.change(screen.getByLabelText('Coluna da descrição'), { target: { value: 'Descrição' } });
  fireEvent.change(screen.getByLabelText('Coluna do valor'), { target: { value: 'Valor' } });
  fireEvent.submit(document.querySelector<HTMLInputElement>('#bi-file')!.closest('form')!);
  fireEvent.change(await screen.findByRole('combobox', { name: 'Categoria da linha 2' }), { target: { value: 'cat1' } });
  const button = screen.getByRole<HTMLButtonElement>('button', { name: /^Importar/ });
  return { calls, button };
}

describe('benefit import confirmation with an uncertain outcome (FIN-057)', () => {
  it('keeps «Importar» off and says the file may have been recorded when the gateway times out', async () => {
    const { calls, button } = await ready({
      'POST /finance/imports/b1/confirm': { status: 504, body: { title: 'Tempo esgotado fictício', status: 504 } },
    });
    fireEvent.click(button);

    expect(await screen.findByText(/A importação pode já ter sido gravada/)).toBeTruthy();
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(calls.filter((c) => c.path === '/finance/imports/b1/confirm')).toHaveLength(1);
  });

  it('leaves «Importar» on after a refusal the server is sure about', async () => {
    const { button } = await ready({
      'POST /finance/imports/b1/confirm': { status: 400, body: { title: 'Recusa fictícia', status: 400 } },
    });
    fireEvent.click(button);

    expect(await screen.findByText('Recusa fictícia')).toBeTruthy();
    expect(screen.queryByText(/pode já ter sido gravada/)).toBeNull();
    expect(button.disabled).toBe(false);
  });

  it('follows a confirmation that is still running and shows its result', async () => {
    const { calls, button } = await ready({
      'POST /finance/imports/b1/confirm': { status: 202, body: { state: 'RUNNING', total: 1, done: 0, error: null, result: null } },
      'GET /finance/imports/b1/confirmation': {
        body: { state: 'DONE', total: 1, done: 1, error: null, result: { imported: 1, skipped: 0 } },
      },
    });
    fireEvent.click(button);

    await waitFor(() => expect(calls.some((c) => c.path === '/finance/imports/b1/confirmation')).toBe(true), { timeout: 4000 });
    expect(await screen.findByRole('button', { name: 'Fechar' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Categoria da linha 2' })).toBeNull();
  });
});
