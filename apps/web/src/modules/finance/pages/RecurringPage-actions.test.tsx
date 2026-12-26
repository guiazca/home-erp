// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { RecurringPage } from './RecurringPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const rule = {
  id: 'r1',
  name: 'Internet Ficticia',
  expectedAmount: '39.900000',
  isVariable: false,
  currency: 'EUR',
  frequency: 'MONTHLY',
  dayOfMonth: 5,
  categoryId: 'cat1',
  accountId: 'acc1',
  contractId: 'ct1',
  responsiblePersonId: 'pe1',
  startDate: '2026-01-05',
  toleranceDays: 5,
  variancePercent: '10',
  isActive: true,
  category: null,
  account: null,
  nextCharges: [],
  dismissedCount: 0,
};

const routes = (over: Record<string, unknown> = {}) => ({
  'GET /finance/recurring': { body: [rule] },
  'GET /finance/accounts': { body: [] },
  'GET /finance/categories/flat': { body: [] },
  'GET /finance/contracts': { body: [] },
  'GET /people': { body: [] },
  ...over,
});

const patches = (calls: { method: string; path: string; body: unknown }[]) =>
  calls.filter((c) => c.method === 'PATCH' && c.path === '/finance/recurring/r1');

describe('recurring rules: pausing and resuming', () => {
  it('pauses an active rule with a PATCH that turns it off', async () => {
    const calls = mockApi({ ...routes(), 'PATCH /finance/recurring/r1': { body: {} } });
    renderWithClient(<RecurringPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Pausar' }));

    await waitFor(() => expect(patches(calls)).toHaveLength(1));
    expect(patches(calls)[0]!.body).toEqual({ isActive: false });
  });

  it('resumes a paused rule with a PATCH that turns it back on', async () => {
    const calls = mockApi({
      ...routes({ 'GET /finance/recurring': { body: [{ ...rule, isActive: false }] } }),
      'PATCH /finance/recurring/r1': { body: {} },
    });
    renderWithClient(<RecurringPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reativar' }));

    await waitFor(() => expect(patches(calls)).toHaveLength(1));
    expect(patches(calls)[0]!.body).toEqual({ isActive: true });
  });

  it('shows the server reason when pausing fails, and leaves the rule as it was', async () => {
    mockApi({
      ...routes(),
      'PATCH /finance/recurring/r1': {
        status: 409,
        body: { type: 'x', title: 'Conflito', status: 409, detail: 'Regra bloqueada fictícia.' },
      },
    });
    renderWithClient(<RecurringPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Pausar' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Regra bloqueada fictícia.');
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy();
  });
});

// WEB-07-01: only refusals of the server were shown.
describe('recurring rules: without a connection', () => {
  it('says that pausing failed', async () => {
    mockApi({ ...routes(), 'PATCH /finance/recurring/r1': () => Promise.reject(new TypeError('Failed to fetch')) });
    renderWithClient(<RecurringPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Pausar' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/contactar o servidor/);
  });

  it('says that saving failed, and keeps the form', async () => {
    mockApi({ ...routes(), 'PATCH /finance/recurring/r1': () => Promise.reject(new TypeError('Failed to fetch')) });
    renderWithClient(<RecurringPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Internet nova' } });
    fireEvent.submit(screen.getByLabelText('Nome').closest('form')!);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/contactar o servidor/);
    expect(within(alert.closest('form')!).getByLabelText<HTMLInputElement>('Nome').value).toBe('Internet nova');
  });
});

describe('recurring rules: editing clears what the user emptied', () => {
  it('sends the optional links and the expected amount as null when they are emptied', async () => {
    const calls = mockApi({ ...routes(), 'PATCH /finance/recurring/r1': { body: {} } });
    renderWithClient(<RecurringPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText(/Valor esperado/), { target: { value: '' } });
    for (const label of ['Categoria', 'Conta', 'Contrato', 'Responsável']) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: '' } });
    }
    fireEvent.submit(screen.getByLabelText('Nome').closest('form')!);

    await waitFor(() => expect(patches(calls)).toHaveLength(1));
    expect(patches(calls)[0]!.body).toMatchObject({
      expectedAmount: null,
      categoryId: null,
      accountId: null,
      contractId: null,
      responsiblePersonId: null,
    });
  });

  it('shows the server reason when the save is refused', async () => {
    mockApi({
      ...routes(),
      'PATCH /finance/recurring/r1': {
        status: 422,
        body: { type: 'x', title: 'Dados inválidos', status: 422, detail: 'Dia inválido fictício.' },
      },
    });
    renderWithClient(<RecurringPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Nome alterado fictício' } });
    fireEvent.submit(screen.getByLabelText('Nome').closest('form')!);

    const alert = await screen.findByText('Dia inválido fictício.');
    // The refusal keeps what the person typed, so they can correct it and save again.
    expect(within(alert.closest('form')!).getByLabelText<HTMLInputElement>('Nome').value).toBe('Nome alterado fictício');
  });
});

describe('recurring rules: a charge whose date has passed', () => {
  const charge = { id: 'ch1', dueDate: '2026-09-05', expectedAmount: '39.900000', status: 'EXPECTED' };

  it('is shown as overdue, as the calendar does', async () => {
    mockApi(routes({ 'GET /finance/recurring': { body: [{ ...rule, nextCharges: [{ ...charge, overdue: true }] }] } }));
    renderWithClient(<RecurringPage me={ME} />);

    expect((await screen.findAllByText('Vencida')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Esperada')).toBeNull();
  });

  it('stays expected while it is not due', async () => {
    mockApi(routes({ 'GET /finance/recurring': { body: [{ ...rule, nextCharges: [{ ...charge, overdue: false }] }] } }));
    renderWithClient(<RecurringPage me={ME} />);

    expect((await screen.findAllByText('Esperada')).length).toBeGreaterThan(0);
  });
});
