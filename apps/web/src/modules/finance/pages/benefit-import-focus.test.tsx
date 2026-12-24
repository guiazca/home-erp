// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { BenefitImport } from './BenefitImport';
import type { BenefitCard, BenefitMovement } from '../../../lib/benefits';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CARD = { id: 'b1', name: 'Refeição Teste', currency: 'EUR' } as BenefitCard;
const MOVEMENTS = [
  { transactionId: 't9', date: '2026-08-01', description: 'Almoço sintético', status: 'POSTED', reversibleAmount: '10.000000' },
] as unknown as BenefitMovement[];

// UI-013: the file step is replaced by the confirmation when it is submitted. The button that was
// focused leaves the page, so the focus must go to the confirmation's heading.
describe('benefit import steps move the focus (UI-013)', () => {
  it('moves the focus to the confirmation heading after the file is previewed', async () => {
    mockApi({
      'GET /finance/categories/flat': { body: [] },
      'POST /finance/imports': {
        body: {
          batchId: 'b-1',
          warnings: [],
          skippedLines: [],
          physicalLines: 2,
          records: [
            {
              id: 'r1',
              lineNumber: 1,
              amount: '5.000000',
              description: 'Carga sintética',
              verdict: 'NEW',
              date: '2026-08-15',
              duplicateReason: null,
              errors: [],
              suggestedCategoryId: null,
            },
          ],
        },
      },
    });
    renderWithClient(<BenefitImport me={ME} card={CARD} movements={MOVEMENTS} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Ficheiro CSV'), {
      target: { files: [new File(['data;descricao;valor\n1;2;3\n'], 'a.csv')] },
    });
    await screen.findByLabelText('Formato da data');
    const submit = screen.getByRole('button', { name: 'Pré-visualizar' });
    submit.focus();
    fireEvent.submit(submit.closest('form')!);
    const heading = await screen.findByRole('heading', { name: 'Confirmar importação' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });
});
