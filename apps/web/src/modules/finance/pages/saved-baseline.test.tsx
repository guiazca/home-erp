// @vitest-environment jsdom
// Issue #619: after a successful save, what was saved is the new baseline of the form.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import i18next from '../../../i18n';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import { CardActions } from './CardActions';
import { CardsPage } from './CardsPage';
import { RatesPage } from './RatesPage';
import { FamilyPage } from '../../../platform/pages/FamilyPage';
import type { Account, CardSummary } from '../../../lib/api';

/** Whether the browser would ask before the tab is closed: the guard is on. */
const asksBeforeLeaving = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const write = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });

beforeEach(async () => {
  await i18next.changeLanguage('pt-PT');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('RatesPage', () => {
  const labels = () => {
    const t = i18next.getFixedT('pt-PT', 'rates');
    return { from: t('form.from'), to: t('form.to'), date: t('form.date'), source: t('form.source'), submit: t('form.submit') };
  };
  const rateField = () => screen.getByPlaceholderText<HTMLInputElement>(i18next.t('form.ratePlaceholder', { ns: 'rates' }));
  const fill = () => {
    write(labels().from, 'BRL');
    write(labels().date, '2026-01-15');
    write(labels().source, 'Fonte de teste');
    fireEvent.change(rateField(), { target: { value: '0,165' } });
  };

  it('does not ask to leave once the rate is saved, although pair and date stay filled in', async () => {
    mockApi({
      'GET /finance/exchange-rates': { body: { items: [], nextCursor: null } },
      'POST /finance/exchange-rates': { status: 201, body: { id: 'r1' } },
    });
    renderWithClient(<RatesPage me={ME} />);
    fill();
    expect(asksBeforeLeaving()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: labels().submit }));
    await waitFor(() => expect(rateField().value).toBe(''));
    expect(field(labels().from).value).toBe('BRL');
    expect(asksBeforeLeaving()).toBe(false);

    // The next edit counts again, and going back to what was saved does not.
    write(labels().from, 'USD');
    expect(asksBeforeLeaving()).toBe(true);
    write(labels().from, 'BRL');
    expect(asksBeforeLeaving()).toBe(false);
  });

  it('still asks after a save that failed', async () => {
    mockApi({
      'GET /finance/exchange-rates': { body: { items: [], nextCursor: null } },
      'POST /finance/exchange-rates': { status: 422, body: { title: 'Taxa recusada', status: 422 } },
    });
    renderWithClient(<RatesPage me={ME} />);
    fill();
    fireEvent.click(screen.getByRole('button', { name: labels().submit }));
    await screen.findByText(/Taxa recusada/);
    expect(asksBeforeLeaving()).toBe(true);
  });

  it('keeps asking for what was changed while the save was on its way', async () => {
    let answer: (value: { status: number; body: unknown }) => void = () => {};
    mockApi({
      'GET /finance/exchange-rates': { body: { items: [], nextCursor: null } },
      'POST /finance/exchange-rates': () => new Promise((resolve) => (answer = resolve)),
    });
    renderWithClient(<RatesPage me={ME} />);
    fill();
    fireEvent.click(screen.getByRole('button', { name: labels().submit }));
    await waitFor(() => expect(screen.queryByRole('button', { name: labels().submit })).toBeNull());
    write(labels().from, 'USD');
    answer({ status: 201, body: { id: 'r1' } });
    await waitFor(() => expect(rateField().value).toBe(''));
    expect(asksBeforeLeaving()).toBe(true);
  });
});

const CARD = {
  id: 'k1',
  name: 'Cartão fictício',
  currency: 'EUR',
  status: 'ACTIVE',
  creditLimit: '1000.00',
  closingDay: 25,
  dueDay: 8,
  holderPersonId: null,
  paymentAccount: null,
} as unknown as CardSummary;

describe('cards', () => {
  const t = () => i18next.getFixedT('pt-PT', 'cards');

  it('reopens the edit of a card without unsaved changes after a save', async () => {
    mockApi({ 'GET /people': { body: [] }, 'PATCH /finance/cards/k1': { body: {} } });
    renderWithClient(<CardActions card={CARD} accounts={[] as Account[]} writable />);
    fireEvent.click(screen.getByRole('button', { name: t()('actions.edit') }));
    fireEvent.change(screen.getByDisplayValue('Cartão fictício'), { target: { value: 'Cartão novo' } });
    expect(asksBeforeLeaving()).toBe(true);
    fireEvent.submit(screen.getByDisplayValue('Cartão novo').closest('form')!);
    fireEvent.click(await screen.findByRole('button', { name: t()('actions.edit') }));
    expect(screen.getByDisplayValue('Cartão novo')).toBeTruthy();
    expect(asksBeforeLeaving()).toBe(false);
  });

  it('reopens the new card form without unsaved changes after a card is created', async () => {
    mockApi({
      'GET /people': { body: [] },
      'GET /finance/cards': { body: [] },
      'GET /finance/accounts': { body: [] },
      'POST /finance/cards': { status: 201, body: { id: 'k2' } },
    });
    renderWithClient(<CardsPage me={ME} />);
    const open = () => screen.findByRole('button', { name: t()('newCard') });
    fireEvent.click(await open());
    const day = screen.getByDisplayValue('25');
    const form = day.closest('form')!;
    fireEvent.change(day, { target: { value: '20' } });
    expect(asksBeforeLeaving()).toBe(true);
    fireEvent.submit(form);
    fireEvent.click(await open());
    expect(screen.getByDisplayValue('20')).toBeTruthy();
    expect(asksBeforeLeaving()).toBe(false);
  });
});

describe('invites', () => {
  it('does not ask to leave once the invite is created, although the access level stays chosen', async () => {
    const t = i18next.getFixedT('pt-PT', 'family');
    mockApi({
      'GET /instance': { body: { isInstanceAdmin: true } },
      'GET /people': { body: [] },
      'GET /members': { body: [] },
      'GET /invites': { body: { items: [], nextCursor: null } },
      'POST /invites': { status: 201, body: { token: 'dummy-token' } },
    });
    renderWithClient(<FamilyPage me={ME} />);
    const create = await screen.findByRole('button', { name: t('invites.create') });
    const role = create.closest('form')!.querySelector<HTMLSelectElement>('select:has(option[value="VIEWER"])')!;
    fireEvent.change(role, { target: { value: 'VIEWER' } });
    expect(asksBeforeLeaving()).toBe(true);
    fireEvent.click(create);
    await screen.findByDisplayValue(/dummy-token/);
    expect(role.value).toBe('VIEWER');
    expect(asksBeforeLeaving()).toBe(false);
  });
});
