// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { BenefitImport } from './BenefitImport';
import type { BenefitCard } from '../../../lib/benefits';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = () => {
  const calls = mockApi({
    'GET /finance/categories/flat': { body: [{ id: 'out', parentId: 'root', name: 'Compras', path: 'Casa › Compras', type: 'EXPENSE' }] },
    'POST /finance/imports': {
      body: {
        batchId: 'b-1',
        warnings: [],
        records: [
          {
            id: 'r2',
            lineNumber: 2,
            date: '2026-08-15',
            amount: '-30.000000',
            description: 'Compra sintética',
            verdict: 'NEW',
            duplicateReason: null,
            errors: [],
            suggestedCategoryId: 'out',
          },
        ],
      },
    },
    'POST /finance/imports/b-1/confirm': {
      body: {
        imported: 0,
        skipped: 1,
        errors: [
          {
            recordId: 'r2',
            message: 'Possível duplicado de movimento registado: movimento sintético.',
            reason: { code: 'IMPORT_CARD_PAYMENT_RECORDED' },
          },
        ],
      },
    },
  });
  const card = { id: 'b1', name: 'Refeição Teste', currency: 'EUR' } as BenefitCard;
  renderWithClient(<BenefitImport me={ME} card={card} movements={[]} onClose={() => {}} />);
  return calls;
};

const preview = async () => {
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), {
    target: { files: [new File(['data;descricao;valor\n1;2;3\n'], 'a.csv')] },
  });
  await screen.findByLabelText('Formato da data');
  fireEvent.submit(screen.getByRole('button', { name: 'Pré-visualizar' }).closest('form')!);
  await screen.findByRole('heading', { name: 'Confirmar importação' });
};
const bodies = (calls: FetchCall[]) =>
  calls
    .filter((c) => c.path === '/finance/imports/b-1/confirm')
    .map((c) => (c.body as { selections: Array<Record<string, unknown>> }).selections);
const send = async (calls: FetchCall[], times: number) => {
  const button = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Importar 1 linha/ });
  await waitFor(() => expect(button().disabled).toBe(false));
  fireEvent.click(button());
  await waitFor(() => expect(bodies(calls).length).toBe(times));
  return bodies(calls)[times - 1]!;
};

const LINE = () => screen.getByRole<HTMLInputElement>('checkbox', { name: /Compra sintética/ });
const RECORDED = /Linha 2: Declaro que não é o pagamento, a despesa ou outro movimento já registado/;

describe('benefit import: a line refused as a recorded movement can be declared', () => {
  it('offers the declaration, unticked, when the file is loaded again', async () => {
    const calls = open();
    await preview();
    expect(screen.queryByLabelText(RECORDED)).toBeNull();
    expect(await send(calls, 1)).toEqual([{ recordId: 'r2', categoryId: 'out' }]);
    fireEvent.click(await screen.findByRole('button', { name: 'Carregar o ficheiro de novo' }));
    // Nothing chosen yet: leaving now loses nothing, so nothing asks (#619).
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(false);

    await preview();
    // Refused before: no longer ticked for the person.
    expect(LINE().checked).toBe(false);
    expect(screen.getByText(/A confirmação anterior recusou esta linha/)).toBeTruthy();
    fireEvent.click(LINE());
    expect(screen.getByLabelText<HTMLInputElement>(RECORDED).checked).toBe(false);
    // Ticked without the declaration: nothing can be sent, and the screen says why.
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Importar 1 linha/ }).disabled).toBe(true);
    expect(screen.getByText(/Falta a declaração de outro movimento na linha 2/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(RECORDED));
    expect(await send(calls, 2)).toEqual([{ recordId: 'r2', categoryId: 'out', notRecordedMovement: true }]);
  });
});
