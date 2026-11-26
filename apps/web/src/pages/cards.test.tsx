// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { CardRefundForm, UnassignedMovements } from './CardTools';
import { CardLineChoice, cardSelection, type CardChoice } from './CardLineChoice';
import { mockApi, renderWithClient } from '../test-utils';
import type { CardSummary, PreviewRecord } from '../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const card = { id: 'c1', accountId: 'a1', name: 'Visa Fictício', currency: 'EUR', status: 'ACTIVE', creditBalance: '0.000000' } as CardSummary;
const line = (over: Partial<PreviewRecord> = {}): PreviewRecord => ({
  id: 'r1', lineNumber: 2, date: '2026-11-10', amount: '20.000000', currency: 'EUR', description: 'PAGAMENTO', externalId: null,
  verdict: 'NEW', duplicateReason: null, duplicateOfId: null, errors: [], suggestedCategoryId: null, suggestedCategoryName: null,
  cardCredit: { suggestion: { kind: 'PAYMENT', reason: 'A descrição fala em pagamento.' }, existingPayment: null },
  ...over,
});

describe('positive card lines (C4-A)', () => {
  it('sends nothing for a line without a choice, even with a suggestion', () => {
    expect(cardSelection(line(), undefined)).toBeNull();
    expect(cardSelection(line(), { kind: '' })).toBeNull();
  });

  it('holds the import while a choice is incomplete', () => {
    expect(cardSelection(line(), { kind: 'REFUND' })).toBe('incomplete');
    expect(cardSelection(line(), { kind: 'PAYMENT', fromAccountId: 'b' })).toBe('incomplete');
    expect(cardSelection(line(), { kind: 'PAYMENT', fromAccountId: 'b', statementId: 's' })).toEqual({ recordId: 'r1', cardLine: 'PAYMENT', paymentFromAccountId: 'b', statementId: 's' });
  });

  it('links a recorded payment instead of creating another', () => {
    const record = line({ cardCredit: { suggestion: null, existingPayment: { transactionId: 't9', daysApart: 1, ambiguous: false } } });
    expect(cardSelection(record, { kind: 'PAYMENT' })).toEqual({ recordId: 'r1', cardLine: 'PAYMENT', linkToTransactionId: 't9' });
  });

  it('starts on «ignore» and shows the suggestion only as text', () => {
    mockApi({});
    const onChange = vi.fn<(next: CardChoice) => void>();
    renderWithClient(<CardLineChoice record={line()} choice={{ kind: '' }} onChange={onChange} cardId="c1" currency="EUR" categories={[]} accounts={[]} locale="pt-PT" />);
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'O que é a linha 2' }).value).toBe('');
    expect(screen.getByText(/Sugestão: pagamento/)).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('older movements without a statement (C3-B)', () => {
  const movement = {
    id: 'm1', kind: 'INCOME', date: '2026-10-02', description: 'Crédito antigo', amount: '30.000000', currency: 'EUR',
    preview: { statementClosingDate: '2026-10-20', createsStatement: true, changes: [{ closingDate: '2026-10-20', before: { total: '0.000000', outstanding: '0.000000', creditCarriedForward: '0.000000' }, after: { total: '-30.000000', outstanding: '0.000000', creditCarriedForward: '30.000000' } }] },
  };

  it('shows before and after, and writes only after confirmation', async () => {
    const calls = mockApi({ 'GET /cards/c1/unassigned-movements': { body: [movement] }, 'POST /cards/c1/unassigned-movements/m1/assign': { status: 201, body: {} } });
    renderWithClient(<UnassignedMovements card={card} locale="pt-PT" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rever e associar' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('será criada');
    expect(dialog.textContent).toContain('saldo a favor a transitar');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Associar à fatura' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
  });
});

describe('card refund form (C5-A)', () => {
  it('sends the amount as a string, without a purchase unless one is chosen', async () => {
    const calls = mockApi({
      'GET /categories/flat': { body: [{ id: 'k1', name: 'Devoluções', type: 'INCOME', parentId: 'p', path: 'Receitas / Devoluções' }] },
      'GET /transactions': { body: { items: [] } },
      'POST /transactions/card-refund': { status: 201, body: { linked: '0.000000', unidentified: '12.500000' } },
    });
    renderWithClient(<CardRefundForm card={card} locale="pt-PT" onClose={() => undefined} />);
    await screen.findByText('Receitas / Devoluções');
    fireEvent.change(screen.getByLabelText('Valor devolvido (EUR)'), { target: { value: '12,50' } });
    fireEvent.change(screen.getByLabelText('Categoria de receita'), { target: { value: 'k1' } });
    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Devolução fictícia' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Registar devolução' }));
    await screen.findByText(/Devolução registada/);
    const sent = calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>;
    expect(sent).toMatchObject({ cardId: 'c1', amount: '12.50', categoryId: 'k1' });
    expect(sent.purchaseTransactionId).toBeUndefined();
    expect(String(sent.idempotencyKey).length).toBeGreaterThanOrEqual(8);
  });
});
