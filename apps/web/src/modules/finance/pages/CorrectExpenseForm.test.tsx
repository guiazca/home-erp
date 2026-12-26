// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { CorrectExpenseForm } from './CorrectExpenseForm';
import type { Category, Transaction } from '../../../lib/api';
import { mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const categories = [
  { id: 'cat1', name: 'Alimentação', type: 'EXPENSE', parentId: 'root', path: 'Despesas / Alimentação' },
  { id: 'cat2', name: 'Transporte', type: 'EXPENSE', parentId: 'root', path: 'Despesas / Transporte' },
] as unknown as Category[];

const transaction = (overrides: Partial<Record<string, unknown>> = {}) =>
  ({
    id: 't1',
    kind: 'EXPENSE',
    status: 'CLEARED',
    description: 'Café fictício',
    date: '2026-11-10T00:00:00.000Z',
    merchant: null,
    category: { id: 'cat1', name: 'Alimentação', type: 'EXPENSE' },
    accounts: [{ id: 'a', name: 'Banco', kind: 'ASSET', amount: '-1.000000' }],
    amount: '1.000000',
    currency: 'EUR',
    refundLinked: '0.000000',
    installment: null,
    ...overrides,
  }) as unknown as Transaction;

const render = (tx: Transaction = transaction()) => {
  const onDone = vi.fn();
  const onCancel = vi.fn();
  renderWithClient(<CorrectExpenseForm transaction={tx} categories={categories} onDone={onDone} onCancel={onCancel} />);
  return { onDone, onCancel };
};

const fillReason = () => fireEvent.change(screen.getByLabelText(/Motivo da correção/), { target: { value: 'valor errado' } });

describe('CorrectExpenseForm: what is prefilled and what is sent', () => {
  it('leaves the category empty when the original has none', () => {
    render(transaction({ category: null }));

    expect(screen.getByLabelText<HTMLSelectElement>('Categoria').value).toBe('');
  });

  it('sends the date, category and merchant the person changed, trimming the merchant', async () => {
    const calls = mockApi({
      'POST /finance/transactions/t1/correct': { body: { id: 't9', cancelledId: 't1', correlationId: 'c' } },
    });
    const { onDone } = render();

    fireEvent.change(screen.getByLabelText('Data'), { target: { value: '2026-11-12' } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'cat2' } });
    fireEvent.change(screen.getByLabelText('Estabelecimento'), { target: { value: '  Loja Ficticia  ' } });
    fillReason();
    fireEvent.submit(screen.getByLabelText(/Motivo da correção/).closest('form')!);

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const body = calls.find((c) => c.path === '/finance/transactions/t1/correct')!.body as Record<string, unknown>;
    expect(body).toMatchObject({ categoryId: 'cat2', date: '2026-11-12', merchantName: 'Loja Ficticia' });
  });

  it('omits the merchant when the field is left blank', async () => {
    const calls = mockApi({
      'POST /finance/transactions/t1/correct': { body: { id: 't9', cancelledId: 't1', correlationId: 'c' } },
    });
    const { onDone } = render();

    fillReason();
    fireEvent.submit(screen.getByLabelText(/Motivo da correção/).closest('form')!);

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const body = calls.find((c) => c.path === '/finance/transactions/t1/correct')!.body as Record<string, unknown>;
    expect('merchantName' in body).toBe(false);
  });
});

// Whether the unsaved-changes guard is armed: it cancels the page unload while the form is dirty.
const guardArmed = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('CorrectExpenseForm: unsaved changes (senior review WEB-05-01)', () => {
  it('is not armed while nothing was changed', () => {
    render();
    expect(guardArmed()).toBe(false);
  });

  it('is armed when only the category changes', () => {
    render();
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'cat2' } });
    expect(guardArmed()).toBe(true);
  });

  it('is armed when only the date changes', () => {
    render();
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: '2026-11-12' } });
    expect(guardArmed()).toBe(true);
  });

  it('is armed when only the merchant changes', () => {
    render();
    fireEvent.change(screen.getByLabelText('Estabelecimento'), { target: { value: 'Loja Ficticia' } });
    expect(guardArmed()).toBe(true);
  });

  it('sends the currency of the original with the corrected amount', async () => {
    const calls = mockApi({
      'POST /finance/transactions/t1/correct': { body: { id: 't9', cancelledId: 't1', correlationId: 'c' } },
    });
    const { onDone } = render();
    fillReason();
    fireEvent.submit(screen.getByLabelText(/Motivo da correção/).closest('form')!);

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const body = calls.find((c) => c.path === '/finance/transactions/t1/correct')!.body as Record<string, unknown>;
    expect(body).toMatchObject({ currency: 'EUR', amount: '1.00' });
  });
});

describe('CorrectExpenseForm: what a failed correction says', () => {
  it('treats a 409 as an uncertain result and blocks a blind second save', async () => {
    mockApi({ 'POST /finance/transactions/t1/correct': { status: 409, body: { type: 'x', title: 'Conflito', status: 409 } } });
    render();
    fillReason();
    fireEvent.submit(screen.getByLabelText(/Motivo da correção/).closest('form')!);

    expect(await screen.findByText(/O resultado é incerto/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Resultado incerto' }).disabled).toBe(true);
  });

  it('shows another server failure as an error, not as an uncertain result', async () => {
    mockApi({
      'POST /finance/transactions/t1/correct': {
        status: 500,
        body: { type: 'x', title: 'Falha interna', status: 500, detail: 'Falha fictícia.' },
      },
    });
    render();
    fillReason();
    fireEvent.submit(screen.getByLabelText(/Motivo da correção/).closest('form')!);

    expect(await screen.findByText(/Erro:/)).toBeTruthy();
    expect(screen.queryByText(/O resultado é incerto/)).toBeNull();
  });

  it('shows a network failure as a network error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    render();
    fillReason();
    fireEvent.submit(screen.getByLabelText(/Motivo da correção/).closest('form')!);

    expect(await screen.findByText(/A correção pode não ter sido lançada/)).toBeTruthy();
  });
});

describe('CorrectExpenseForm: category path and unsaved changes (FIN-059)', () => {
  const closingAsksFirst = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('offers each category with its whole path', () => {
    render();

    expect(screen.getByRole('option', { name: 'Despesas / Transporte' })).toBeTruthy();
  });

  it.each([
    ['Categoria', 'cat2'],
    ['Data', '2026-11-12'],
    ['Estabelecimento', 'Loja Ficticia'],
  ])('counts a change of «%s» as unsaved', (label, value) => {
    render();
    expect(closingAsksFirst()).toBe(false);

    fireEvent.change(screen.getByLabelText(label), { target: { value } });

    expect(closingAsksFirst()).toBe(true);
  });
});
