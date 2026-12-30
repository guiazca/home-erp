// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MailBlockedSenders } from './MailBlockedSenders';
import { MailBlockSender } from './MailBlockSender';
import { mockApi, renderWithClient } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT_ID = '22222222-2222-4222-8222-222222222222';
const PATH = `/mail/accounts/${ACCOUNT_ID}/blocked-senders`;
const blocked = (sender: string) => ({ sender, blockedAt: '2026-12-30T08:00:00.000Z' });
const FAILED = { status: 503, body: { status: 503, title: 'Indisponível', detail: 'Serviço indisponível.' } };

describe('MailBlockedSenders', () => {
  it('takes no space while nobody is blocked', async () => {
    const calls = mockApi({ [`GET ${PATH}`]: { body: { senders: [] } } });
    const { container } = renderWithClient(<MailBlockedSenders accountId={ACCOUNT_ID} writable />);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(container.textContent).toBe('');
  });

  it('says the list could not be read, instead of looking empty', async () => {
    mockApi({ [`GET ${PATH}`]: FAILED });
    renderWithClient(<MailBlockedSenders accountId={ACCOUNT_ID} writable />);
    expect((await screen.findByRole('alert')).textContent).toContain('Serviço indisponível.');
  });

  it('lists who is blocked and since when, and unblocks only the chosen one', async () => {
    let senders = [blocked('a+b@loja.example.test'), blocked('outra@example.test')];
    const calls = mockApi({
      [`GET ${PATH}`]: () => ({ body: { senders } }),
      // The plus sign must travel encoded: as a space it would name another sender.
      [`DELETE ${PATH}?sender=a%2Bb%40loja.example.test`]: () => {
        senders = senders.slice(1);
        return { status: 204 };
      },
    });
    renderWithClient(<MailBlockedSenders accountId={ACCOUNT_ID} writable />);

    const row = await screen.findByRole('row', { name: /a\+b@loja\.example\.test/ });
    expect(within(row).getByText('30/12/2026')).toBeTruthy();
    fireEvent.click(within(row).getByRole('button', { name: 'Desbloquear a+b@loja.example.test' }));

    await waitFor(() => expect(screen.queryByText('a+b@loja.example.test')).toBeNull());
    expect(screen.getByText('outra@example.test')).toBeTruthy();
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1);
  });

  it('keeps the sender listed and shows the reason when unblocking fails', async () => {
    mockApi({
      [`GET ${PATH}`]: { body: { senders: [blocked('loja@example.test')] } },
      [`DELETE ${PATH}`]: FAILED,
    });
    renderWithClient(<MailBlockedSenders accountId={ACCOUNT_ID} writable />);
    fireEvent.click(await screen.findByRole('button', { name: 'Desbloquear loja@example.test' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Serviço indisponível.');
    expect(screen.getByRole('row', { name: /loja@example\.test/ })).toBeTruthy();
  });

  it('shows the list to a reader without any way to change it', async () => {
    mockApi({ [`GET ${PATH}`]: { body: { senders: [blocked('loja@example.test')] } } });
    renderWithClient(<MailBlockedSenders accountId={ACCOUNT_ID} writable={false} />);
    expect(await screen.findByText('loja@example.test')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Ações' })).toBeNull();
  });
});

describe('MailBlockSender', () => {
  it('never says a sender is blocked when the server refused it', async () => {
    mockApi({ [`GET ${PATH}`]: { body: { senders: [] } }, [`POST ${PATH}`]: FAILED });
    renderWithClient(<MailBlockSender accountId={ACCOUNT_ID} sender="loja@example.test" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Bloquear loja@example.test' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Serviço indisponível.');
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: 'Bloquear loja@example.test' })).toBeTruthy();
  });
});
