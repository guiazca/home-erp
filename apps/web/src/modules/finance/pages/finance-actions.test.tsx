// @vitest-environment jsdom
// Actions that change money or close an alert and that no other test pressed: what the screen sends,
// and that nothing is sent before the confirmation. Synthetic data only.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BillSettlement } from './BillSettlement';
import { MatchCharge } from './CalendarEventDetail';
import { EventForm } from './CalendarEventForm';
import { ImportMappingForm } from './ImportMappingForm';
import { InboxPage } from './InboxPage';
import type { ColumnMapping } from '../../../lib/api';
import type { CalendarEvent } from '../../../lib/calendar';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Calls = ReturnType<typeof mockApi>;
const writes = (calls: Calls) => calls.filter((c) => c.method !== 'GET');

describe('matching an expected charge with the movement that paid it', () => {
  const charge = {
    id: 'charge:c1',
    title: 'Renda',
    date: '2026-12-05',
    direction: 'OUT',
    currency: 'EUR',
    categoryId: 'cat1',
    expectedChargeId: 'c1',
  } as unknown as CalendarEvent;
  const movement = (id: string, over: object) => ({
    id,
    kind: 'EXPENSE',
    date: '2026-12-05',
    description: id,
    amount: '500.000000',
    currency: 'EUR',
    reversalOfId: null,
    ...over,
  });

  it('offers only movements that can be the payment, and links the chosen one', async () => {
    const calls = mockApi({
      'GET /finance/transactions': {
        body: {
          items: [
            movement('renda-paga', {}),
            movement('salario', { kind: 'INCOME' }),
            movement('em-reais', { currency: 'BRL' }),
            movement('estorno', { reversalOfId: 'x' }),
          ],
          nextCursor: null,
        },
      },
      'POST /finance/recurring/charges/c1/match': { status: 201, body: { matched: true, variancePercent: null } },
    });
    const onDone = vi.fn();
    renderWithClient(<MatchCharge me={ME} event={charge} onDone={onDone} />);

    const select = await screen.findByLabelText<HTMLSelectElement>('Já foi pago? Escolha o movimento');
    await waitFor(() => expect(select.options).toHaveLength(2));
    expect([...select.options].map((o) => o.value)).toEqual(['', 'renda-paga']);
    const link = screen.getByRole<HTMLButtonElement>('button', { name: 'Ligar ao pagamento' });
    expect(link.disabled).toBe(true);

    fireEvent.change(select, { target: { value: 'renda-paga' } });
    fireEvent.click(link);

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(writes(calls)).toEqual([{ method: 'POST', path: '/finance/recurring/charges/c1/match', body: { transactionId: 'renda-paga' } }]);
  });

  it('keeps the choice open and says why when the server refuses', async () => {
    mockApi({
      'GET /finance/transactions': { body: { items: [movement('renda-paga', {})], nextCursor: null } },
      'POST /finance/recurring/charges/c1/match': { status: 409, body: { status: 409, title: 'Conflito', detail: 'Cobrança já paga.' } },
    });
    const onDone = vi.fn();
    renderWithClient(<MatchCharge me={ME} event={charge} onDone={onDone} />);
    await screen.findByRole('option', { name: /renda-paga/ });
    fireEvent.change(screen.getByLabelText('Já foi pago? Escolha o movimento'), { target: { value: 'renda-paga' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ligar ao pagamento' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Cobrança já paga.');
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('ending the series of a manual event', () => {
  it('asks first; cancelling sends nothing, confirming ends the series', async () => {
    const calls = mockApi({
      'GET /finance/calendar/events/ev1': {
        body: {
          title: 'Seguro',
          kind: 'INSURANCE',
          description: null,
          startDate: '2026-01-10',
          frequency: 'MONTHLY',
          endDate: null,
          amount: '35.500000',
          currency: 'EUR',
          amountIsEstimate: true,
          personId: null,
          isCancelled: false,
        },
      },
      'GET /people': { body: [] },
      'PATCH /finance/calendar/events/ev1': { body: {} },
    });
    const onDone = vi.fn();
    renderWithClient(<EventForm me={ME} eventId="ev1" onDone={onDone} />);
    fireEvent.change(await screen.findByLabelText('O valor é'), { target: { value: '0' } });

    fireEvent.click(screen.getByRole('button', { name: 'Terminar a série' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Voltar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes(calls)).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Terminar a série' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirmar e terminar' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(writes(calls)).toHaveLength(1);
    expect(writes(calls)[0]).toMatchObject({
      method: 'PATCH',
      path: '/finance/calendar/events/ev1',
      body: { isCancelled: true, amount: '35.50', currency: 'EUR', amountIsEstimate: false },
    });
  });
});

describe('deciding about money returned on a bill', () => {
  it('reopens the debt with the typed part only after the confirmation', async () => {
    const calls = mockApi({
      'GET /finance/bills/b1/settlement': {
        body: {
          billId: 'b1',
          currency: 'EUR',
          billTotal: '50.000000',
          reduced: '0.000000',
          reopened: '0.000000',
          pending: '20.000000',
          billed: '50.000000',
          paid: '50.000000',
          outstanding: '0.000000',
          adjustments: [],
        },
      },
      'POST /finance/bills/b1/adjustments': { status: 201, body: {} },
    });
    renderWithClient(<BillSettlement billId="b1" locale="pt-PT" writable />);
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: '7,35' } });
    const [, reopen] = screen.getAllByRole('button');

    fireEvent.click(reopen!);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Voltar' }));
    expect(writes(calls)).toEqual([]);

    fireEvent.click(reopen!);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(writes(calls)).toHaveLength(1));
    expect(writes(calls)[0]!.body).toEqual({ kind: 'REOPENED', amount: '7.35' });
  });
});

describe('the attention list', () => {
  const alert = {
    id: 'i1',
    kind: 'UNCATEGORIZED',
    severity: 'MEDIUM',
    title: 'Movimento por categorizar',
    description: null,
    financialImpact: null,
    currency: 'EUR',
    status: 'OPEN',
    snoozedUntil: null,
    createdAt: '2026-11-27T03:00:00Z',
    subject: null,
    evidence: null,
  };

  beforeEach(() => {
    // Only the date: the queries still need real timers. The week crosses the end of the year.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T12:00:00Z') });
  });

  it('snoozes an alert for seven days, across the end of the year', async () => {
    const calls = mockApi({
      'GET /finance/inbox': { body: { items: [alert], nextCursor: null } },
      'PATCH /finance/inbox/i1/snooze': { body: {} },
    });
    renderWithClient(<InboxPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Adiar 7 dias' }));

    await waitFor(() => expect(writes(calls)).toHaveLength(1));
    expect(writes(calls)[0]).toEqual({ method: 'PATCH', path: '/finance/inbox/i1/snooze', body: { until: '2027-01-04' } });
  });

  it('runs the checks and reads the list again', async () => {
    let found = false;
    const calls = mockApi({
      'GET /finance/inbox': () => ({ body: { items: found ? [alert] : [], nextCursor: null } }),
      'POST /finance/inbox/run-checks': () => {
        found = true;
        return { status: 201, body: {} };
      },
    });
    renderWithClient(<InboxPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Verificar agora' }));

    expect(await screen.findByText('Movimento por categorizar')).toBeTruthy();
    expect(writes(calls).map((c) => c.path)).toEqual(['/finance/inbox/run-checks']);
  });
});

describe('saying what each column of a statement is', () => {
  const mapping: ColumnMapping = { date: '', dateFormat: 'DMY', description: '', decimalSeparator: ',', amount: '' };

  function renderForm(amountMode: 'single' | 'split') {
    const onMappingChange = vi.fn();
    const onAmountModeChange = vi.fn();
    const onSubmit = vi.fn();
    renderWithClient(
      <ImportMappingForm
        headingRef={{ current: null }}
        filename="extrato.csv"
        headers={['Data', 'Texto', 'Valor']}
        mapping={mapping}
        onMappingChange={onMappingChange}
        amountMode={amountMode}
        onAmountModeChange={onAmountModeChange}
        encoding={undefined}
        pending={false}
        accountMissing={null}
        onSubmit={onSubmit}
      />,
    );
    return { onMappingChange, onAmountModeChange };
  }

  it('changes one column and keeps the others as they were', () => {
    const { onMappingChange } = renderForm('single');
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: 'Data' } });
    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Texto' } });
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: 'Valor' } });
    expect(onMappingChange.mock.calls.map(([next]) => next as ColumnMapping)).toEqual([
      { ...mapping, date: 'Data' },
      { ...mapping, description: 'Texto' },
      { ...mapping, amount: 'Valor' },
    ]);
  });

  it('switches between one signed column and two columns', () => {
    const { onAmountModeChange } = renderForm('single');
    fireEvent.click(screen.getByLabelText('Colunas separadas de débito e crédito'));
    expect(onAmountModeChange).toHaveBeenCalledWith('split');
    cleanup();
    renderForm('split');
    expect(screen.queryByLabelText('Valor')).toBeNull();
    expect(screen.getByLabelText('Débito (saídas)')).toBeTruthy();
    expect(screen.getByLabelText('Crédito (entradas)')).toBeTruthy();
  });
});
