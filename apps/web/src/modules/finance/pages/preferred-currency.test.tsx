// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { AccountsPage } from './AccountsPage';
import { CardsPage } from './CardsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { Me } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The profile says the preferred currency is suggested when creating accounts and cards (UI-015). */
const PREFERS_BRL: Me = { ...ME, preferences: { country: null, language: null, currency: 'BRL', timezone: null, startPage: null } };

const routes = {
  'GET /finance/accounts': { body: [] },
  'GET /finance/cards': { body: [] },
  'GET /people': { body: [] },
  'POST /finance/cards': { status: 201, body: {} },
};

const currencyField = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Moeda' });

describe('preferred currency (UI-015)', () => {
  it('is suggested for a new account, and the household currency without a preference', async () => {
    mockApi(routes);
    renderWithClient(<AccountsPage me={PREFERS_BRL} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nova conta' }));
    expect(currencyField().value).toBe('BRL');
    cleanup();
    renderWithClient(<AccountsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nova conta' }));
    expect(currencyField().value).toBe('EUR');
  });

  it.each([
    ['the suggestion', PREFERS_BRL, undefined, 'BRL'],
    ['what the person typed over it', PREFERS_BRL, 'usd', 'USD'],
    ['the household currency without a preference', ME, undefined, 'EUR'],
  ])('a new credit card shows a currency field and sends %s', async (_label, me, typed, sent) => {
    const calls = mockApi(routes);
    renderWithClient(<CardsPage me={me} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Novo cartão' }));
    if (typed) fireEvent.change(currencyField(), { target: { value: typed } });
    expect(currencyField().value).toBe(sent);
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Cartão Fictício' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Criar cartão' }).closest('form')!);
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ currency: sent }));
  });
});
