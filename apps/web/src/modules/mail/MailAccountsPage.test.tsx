// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MailAccountsPage } from './MailAccountsPage';
import { ME, mockApi, renderWithClient } from '../../test-utils';
import type { MailAccountView } from './api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT_ID = '22222222-2222-4222-8222-222222222222';
const SUMMARY = `/mail/accounts/${ACCOUNT_ID}/summary`;

function account(over: Partial<MailAccountView> = {}): MailAccountView {
  return {
    id: ACCOUNT_ID,
    provider: 'GMAIL',
    label: 'Correio pessoal',
    status: 'CONNECTED',
    ownerVisible: false,
    connectedAt: '2026-12-20T10:00:00.000Z',
    disconnectedAt: null,
    ...over,
  };
}

describe('MailAccountsPage', () => {
  it('lists the connected accounts with provider, status and owner visibility', async () => {
    mockApi({ 'GET /mail/accounts': { body: { accounts: [account()] } } });
    renderWithClient(<MailAccountsPage me={ME} />);

    const row = await screen.findByRole('row', { name: /Correio pessoal/ });
    expect(within(row).getByText('Gmail')).toBeTruthy();
    expect(within(row).getByText('Ligada')).toBeTruthy();
    expect(within(row).getByText('Não')).toBeTruthy();
  });

  it('says so when no account is connected', async () => {
    mockApi({ 'GET /mail/accounts': { body: { accounts: [] } } });
    renderWithClient(<MailAccountsPage me={ME} />);

    expect(await screen.findByText('Ainda não ligou nenhuma conta de e-mail.')).toBeTruthy();
  });

  it('shows the summary counts and the subscription senders of the chosen account', async () => {
    mockApi({
      'GET /mail/accounts': { body: { accounts: [account()] } },
      [`GET ${SUMMARY}`]: {
        body: {
          messageCount: 120,
          oldCount: 45,
          largeAttachmentCount: 3,
          subscriptionSenders: [{ sender: 'news@loja.example.test', messageCount: 12, totalBytes: 2097152 }],
          senders: [{ sender: 'news@loja.example.test', messageCount: 12, totalBytes: 2097152 }],
        },
      },
    });
    renderWithClient(<MailAccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Ver resumo de Correio pessoal' }));

    expect(await screen.findByText('120')).toBeTruthy();
    expect(screen.getByText('45')).toBeTruthy();
    const sendersTable = await screen.findByRole('table', { name: 'Remetentes com subscrição' });
    expect(within(sendersTable).getByText('news@loja.example.test')).toBeTruthy();
    expect(within(sendersTable).getByText('2,0 MB')).toBeTruthy();
  });

  it('offers a message search under the summary of the chosen account', async () => {
    mockApi({
      'GET /mail/accounts': { body: { accounts: [account()] } },
      [`GET ${SUMMARY}`]: { body: { messageCount: 0, oldCount: 0, largeAttachmentCount: 0, subscriptionSenders: [], senders: [] } },
      [`GET /mail/accounts/${ACCOUNT_ID}/messages`]: { body: { total: 0, messages: [] } },
    });
    renderWithClient(<MailAccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Ver resumo de Correio pessoal' }));

    expect(await screen.findByRole('button', { name: 'Pesquisar' })).toBeTruthy();
  });

  it('disconnects a connected account only after confirmation', async () => {
    const calls = mockApi({
      'GET /mail/accounts': { body: { accounts: [account()] } },
      [`POST /mail/accounts/${ACCOUNT_ID}/disconnect`]: {
        body: account({ status: 'DISCONNECTED', disconnectedAt: '2026-12-28T10:00:00.000Z' }),
      },
    });
    renderWithClient(<MailAccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Desligar Correio pessoal' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: /^Desligar$/ }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/disconnect'))).toBe(true));
  });

  it('keeps the account connected when the disconnect is cancelled', async () => {
    const calls = mockApi({ 'GET /mail/accounts': { body: { accounts: [account()] } } });
    renderWithClient(<MailAccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Desligar Correio pessoal' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Voltar' }));

    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('offers no summary for a disconnected account', async () => {
    mockApi({
      'GET /mail/accounts': { body: { accounts: [account({ status: 'DISCONNECTED', disconnectedAt: '2026-12-22T10:00:00.000Z' })] } },
    });
    renderWithClient(<MailAccountsPage me={ME} />);

    await screen.findByRole('row', { name: /Correio pessoal/ });
    expect(screen.queryByRole('button', { name: 'Ver resumo de Correio pessoal' })).toBeNull();
  });

  it('shows a failure message when the accounts cannot be loaded', async () => {
    mockApi({ 'GET /mail/accounts': { status: 500, body: { title: 'Erro', status: 500 } } });
    renderWithClient(<MailAccountsPage me={ME} />);

    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
