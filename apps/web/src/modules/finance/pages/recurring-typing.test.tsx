// @vitest-environment jsdom
// Financial audit FIN-046: typing an amount key by key must not unmount the recurring form.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { RecurringPage } from './RecurringPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const rule = {
  id: 'r1',
  name: 'Internet Ficticia',
  expectedAmount: '39.900000',
  isVariable: false,
  currency: 'EUR',
  frequency: 'MONTHLY',
  dayOfMonth: 5,
  categoryId: null,
  accountId: null,
  contractId: null,
  responsiblePersonId: null,
  startDate: '2026-01-05',
  toleranceDays: 5,
  variancePercent: '10',
  isActive: true,
  category: null,
  account: null,
  nextCharges: [],
  dismissedCount: 0,
};

const routes = {
  'GET /finance/accounts': { body: [] },
  'GET /finance/categories/flat': { body: [] },
  'GET /finance/contracts': { body: [] },
  'GET /people': { body: [] },
};

/** Every text the field holds on the way to «45,00», then text that is not a number. */
const KEYSTROKES = ['4', '45', '45,', '45,0', '45,00', '45,00x', ',', ''];

describe('recurring form: typing an amount key by key (FIN-046)', () => {
  it('editing a rule: the form stays mounted through every intermediate text of the expected amount', async () => {
    mockApi({ ...routes, 'GET /finance/recurring': { body: [rule] } });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderWithClient(<RecurringPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));

    for (const text of KEYSTROKES) {
      fireEvent.change(screen.getByLabelText(/Valor esperado/), { target: { value: text } });
      expect(screen.queryByLabelText('Nome'), `form unmounted at "${text}"`).not.toBeNull();
      expect(screen.getByLabelText<HTMLInputElement>(/Valor esperado/).value).toBe(text);
    }
  });

  it('a new rule: the form stays mounted through every intermediate text of the expected amount', async () => {
    mockApi({ ...routes, 'GET /finance/recurring': { body: [] } });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderWithClient(<RecurringPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nova recorrência' }));

    for (const text of KEYSTROKES) {
      fireEvent.change(screen.getByLabelText(/Valor esperado/), { target: { value: text } });
      expect(screen.queryByLabelText('Nome'), `form unmounted at "${text}"`).not.toBeNull();
    }
  });

  it('the estimate of the final charge can be typed key by key too', async () => {
    mockApi({ ...routes, 'GET /finance/recurring': { body: [rule] } });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderWithClient(<RecurringPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Data de fim (opcional, ex.: subscrição cancelada)'), { target: { value: '2026-06-30' } });
    fireEvent.change(screen.getByLabelText('Forma de pagamento'), { target: { value: 'ARREARS' } });

    for (const text of ['1', '11', '11,', '11,1', '11,19']) {
      fireEvent.change(screen.getByLabelText(/Valor da última cobrança/), { target: { value: text } });
      expect(screen.queryByLabelText('Nome'), `form unmounted at "${text}"`).not.toBeNull();
    }
  });

  it('asks for the end preview with the amount only while it reads as a number', async () => {
    const calls = mockApi({ ...routes, 'GET /finance/recurring': { body: [rule] } });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderWithClient(<RecurringPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText('Data de fim (opcional, ex.: subscrição cancelada)'), { target: { value: '2026-06-30' } });
    fireEvent.change(screen.getByLabelText(/Valor esperado/), { target: { value: '45,' } });
    fireEvent.change(screen.getByLabelText(/Valor esperado/), { target: { value: '45,5' } });

    const previews = calls.filter((c) => c.path.startsWith('/finance/recurring/end-preview')).map((c) => c.path);
    expect(previews.some((p) => p.includes('expectedAmount=45.5'))).toBe(true);
    expect(previews.some((p) => /expectedAmount=45(%2C|,|&|$)/.test(p))).toBe(false);
  });
});
