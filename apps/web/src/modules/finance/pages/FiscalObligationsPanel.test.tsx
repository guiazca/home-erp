// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { FiscalObligationsPanel } from './FiscalObligationsPanel';
import { mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const catalogue = [
  { id: 'pt-irs', country: 'PT', scope: 'NATIONAL', approxMonth: null, checkedOn: '2026-12-23' },
  { id: 'pt-imi', country: 'PT', scope: 'NATIONAL', approxMonth: 5, checkedOn: '2026-12-23' },
  { id: 'br-iptu', country: 'BR', scope: 'MUNICIPAL', approxMonth: 1, checkedOn: '2026-12-23' },
];

describe('FiscalObligationsPanel', () => {
  it('proposes the next year and an approximate date, and adds the obligation as an editable TAX event', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T12:00:00Z'));
    const calls = mockApi({
      'GET /finance/calendar/fiscal-catalogue': { body: catalogue },
      'POST /finance/calendar/events': { body: { id: 'e-imi', replayed: false } },
    });
    renderWithClient(<FiscalObligationsPanel />);

    const imi = (await screen.findByText('IMI')).closest('li') as HTMLElement;
    expect(within(imi).getByLabelText<HTMLInputElement>('Data').value).toBe('2027-05-01');
    expect(screen.queryByText('Município.')).toBeNull();

    fireEvent.click(within(imi).getByRole('button', { name: 'Adicionar ao calendário' }));

    await waitFor(() => expect(within(imi).getByText('Adicionado ao calendário')).not.toBeNull());
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.path).toBe('/finance/calendar/events');
    expect(post?.body).toMatchObject({ title: 'IMI', startDate: '2027-05-01', kind: 'TAX', idempotencyKey: 'fiscal-pt-imi-2027-05-01' });
  });

  // WEB-06-01
  it('does not say that another year was added', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T12:00:00Z'));
    mockApi({
      'GET /finance/calendar/fiscal-catalogue': { body: catalogue },
      'POST /finance/calendar/events': { body: { id: 'e-imi', replayed: false } },
    });
    renderWithClient(<FiscalObligationsPanel />);
    const imi = (await screen.findByText('IMI')).closest('li') as HTMLElement;
    fireEvent.click(within(imi).getByRole('button', { name: 'Adicionar ao calendário' }));
    await waitFor(() => expect(within(imi).getByText('Adicionado ao calendário')).not.toBeNull());

    fireEvent.change(screen.getByLabelText('Ano'), { target: { value: '2028' } });
    expect(within(imi).getByLabelText<HTMLInputElement>('Data').value).toBe('2028-05-01');
    expect(within(imi).queryByText('Adicionado ao calendário')).toBeNull();

    fireEvent.change(screen.getByLabelText('Ano'), { target: { value: '2027' } });
    expect(within(imi).getByText('Adicionado ao calendário')).not.toBeNull();
  });

  it('keeps the add button off while the obligation has no month and no date was chosen', async () => {
    mockApi({ 'GET /finance/calendar/fiscal-catalogue': { body: catalogue } });
    renderWithClient(<FiscalObligationsPanel />);

    const irs = (await screen.findByText('IRS (declaração Modelo 3)')).closest('li') as HTMLElement;
    expect(within(irs).getByRole<HTMLButtonElement>('button', { name: 'Adicionar ao calendário' }).disabled).toBe(true);
    expect(within(irs).getByText('Sem mês verificado: escolha a data.')).not.toBeNull();
  });
});
