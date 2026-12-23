// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { FiscalObligationsPanel } from './FiscalObligationsPanel';
import { mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const catalogue = [
  {
    id: 'pt-irs',
    country: 'PT',
    name: 'IRS (declaração Modelo 3)',
    scope: 'NATIONAL',
    approxMonth: null,
    note: 'Prazo a confirmar.',
    sourceUrl: null,
    checkedOn: '2026-12-23',
  },
  {
    id: 'pt-imi',
    country: 'PT',
    name: 'IMI',
    scope: 'NATIONAL',
    approxMonth: 5,
    note: 'Pagamento em maio.',
    sourceUrl: null,
    checkedOn: '2026-12-23',
  },
  { id: 'br-iptu', country: 'BR', name: 'IPTU', scope: 'MUNICIPAL', approxMonth: 1, note: 'Município.', sourceUrl: null, checkedOn: '2026-12-23' },
];

describe('FiscalObligationsPanel', () => {
  it('proposes the next year and an approximate date, and adds the obligation as an editable TAX event', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T12:00:00Z'));
    const calls = mockApi({
      'GET /calendar/fiscal-catalogue': { body: catalogue },
      'POST /calendar/events': { body: { id: 'e-imi', replayed: false } },
    });
    renderWithClient(<FiscalObligationsPanel />);

    const imi = (await screen.findByText('IMI')).closest('li') as HTMLElement;
    expect((within(imi).getByLabelText('Data') as HTMLInputElement).value).toBe('2027-05-01');
    expect(screen.queryByText('Município.')).toBeNull();

    fireEvent.click(within(imi).getByRole('button', { name: 'Adicionar ao calendário' }));

    await waitFor(() => expect(within(imi).getByText('Adicionado ao calendário')).not.toBeNull());
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.path).toBe('/calendar/events');
    expect(post?.body).toMatchObject({ title: 'IMI', startDate: '2027-05-01', kind: 'TAX', idempotencyKey: 'fiscal-pt-imi-2027-05-01' });
  });

  it('keeps the add button off while the obligation has no month and no date was chosen', async () => {
    mockApi({ 'GET /calendar/fiscal-catalogue': { body: catalogue } });
    renderWithClient(<FiscalObligationsPanel />);

    const irs = (await screen.findByText('IRS (declaração Modelo 3)')).closest('li') as HTMLElement;
    expect((within(irs).getByRole('button', { name: 'Adicionar ao calendário' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(irs).getByText('Sem mês verificado: escolha a data.')).not.toBeNull();
  });
});
