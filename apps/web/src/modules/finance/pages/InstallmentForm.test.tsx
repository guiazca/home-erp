// @vitest-environment jsdom
// Financial audit FIN-002: the installment form sends one idempotency key per opened form.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { InstallmentForm } from './InstallmentForm';
import type { CardSummary, Category } from '../../../lib/api';
import { mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const cards = [{ id: 'card1', name: 'Cartão Fictício', currency: 'EUR' }] as unknown as CardSummary[];
const categories = [{ id: 'cat1', name: 'Casa', type: 'EXPENSE', parentId: 'root', path: 'Despesas / Casa' }] as unknown as Category[];
const ROUTE = 'POST /finance/transactions/installment-purchase';

const fill = () => {
  fireEvent.change(screen.getByLabelText('Cartão'), { target: { value: 'card1' } });
  fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'cat1' } });
  fireEvent.change(screen.getByLabelText(/Valor total/), { target: { value: '1200,00' } });
  fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Frigorífico fictício' } });
};
const submit = () => fireEvent.submit(screen.getByLabelText('Descrição').closest('form')!);
const render = () => {
  const onDone = vi.fn();
  renderWithClient(<InstallmentForm cards={cards} categories={categories} defaultCurrency="EUR" onDone={onDone} />);
  return onDone;
};

describe('InstallmentForm idempotency (FIN-002)', () => {
  it('sends an idempotency key the API accepts, with the purchase', async () => {
    const calls = mockApi({ [ROUTE]: { body: { planId: 'p1', installments: 10 } } });
    const onDone = render();
    fill();
    submit();

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const body = calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>;
    expect(body).toMatchObject({ cardId: 'card1', categoryId: 'cat1', totalAmount: '1200.00', installmentCount: 10, currency: 'EUR' });
    expect(body.idempotencyKey).toMatch(/^[A-Za-z0-9_-]{8,80}$/);
  });

  it('a retry after a failed request repeats the same key, so the plan is recorded once', async () => {
    let attempt = 0;
    const calls = mockApi({
      [ROUTE]: () =>
        ++attempt === 1 ? { status: 503, body: { title: 'Indisponível', status: 503 } } : { body: { planId: 'p1', installments: 10 } },
    });
    const onDone = render();
    fill();
    submit();
    await screen.findByRole('alert');
    submit();

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    const keys = calls.filter((c) => c.method === 'POST').map((c) => (c.body as { idempotencyKey: string }).idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  it('a 409 (this form already recorded another purchase) says so and does not offer to send again', async () => {
    mockApi({ [ROUTE]: { status: 409, body: { title: 'Conflito', status: 409 } } });
    const onDone = render();
    fill();
    submit();

    expect((await screen.findByRole('alert')).textContent).not.toBe('');
    expect(screen.getByRole<HTMLButtonElement>('button').disabled).toBe(true);
    expect(onDone).not.toHaveBeenCalled();
  });
});
