// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { browser } from './ConnectGmailDialog';
import { MailAccountsPage } from './MailAccountsPage';
import { ME, mockApi, renderWithClient } from '../../test-utils';
import type { MailAccountView } from './api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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
    providerAccountRef: 'pessoa@example.test',
    isHolder: true,
    authorized: true,
    lastSyncedAt: '2026-12-29T09:00:00.000Z',
    syncError: null,
    syncing: false,
    ...over,
  };
}

describe('MailAccountsPage', () => {
  it('lists the accounts with their address and when they were last read', async () => {
    mockApi({ 'GET /mail/accounts': { body: { gmailConfigured: true, accounts: [account()] } } });
    renderWithClient(<MailAccountsPage me={ME} />);

    const row = await screen.findByRole('row', { name: /Correio pessoal/ });
    expect(within(row).getByText('Gmail')).toBeTruthy();
    expect(within(row).getByText('pessoa@example.test')).toBeTruthy();
    expect(within(row).getByText(/^Lida em /)).toBeTruthy();
  });

  it('says so when no account is connected', async () => {
    mockApi({ 'GET /mail/accounts': { body: { gmailConfigured: true, accounts: [] } } });
    renderWithClient(<MailAccountsPage me={ME} />);

    expect(await screen.findByText('Ainda não ligou nenhuma conta de e-mail.')).toBeTruthy();
  });

  it('shows the summary counts and the subscription senders of the chosen account', async () => {
    mockApi({
      'GET /mail/accounts': { body: { gmailConfigured: true, accounts: [account()] } },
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
      'GET /mail/accounts': { body: { gmailConfigured: true, accounts: [account()] } },
      [`GET ${SUMMARY}`]: { body: { messageCount: 0, oldCount: 0, largeAttachmentCount: 0, subscriptionSenders: [], senders: [] } },
      [`GET /mail/accounts/${ACCOUNT_ID}/messages`]: { body: { total: 0, messages: [] } },
    });
    renderWithClient(<MailAccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Ver resumo de Correio pessoal' }));

    expect(await screen.findByRole('button', { name: 'Pesquisar' })).toBeTruthy();
  });

  it('disconnects a connected account only after confirmation', async () => {
    const calls = mockApi({
      'GET /mail/accounts': { body: { gmailConfigured: true, accounts: [account()] } },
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
    const calls = mockApi({ 'GET /mail/accounts': { body: { gmailConfigured: true, accounts: [account()] } } });
    renderWithClient(<MailAccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Desligar Correio pessoal' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Voltar' }));

    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('never calls an account connected before Google authorized it, and offers only what works', async () => {
    mockApi({
      'GET /mail/accounts': {
        body: { gmailConfigured: true, accounts: [account({ authorized: false, lastSyncedAt: null, providerAccountRef: null })] },
      },
    });
    renderWithClient(<MailAccountsPage me={ME} />);

    expect(await screen.findByText('Falta autorizar no Gmail')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ligar Gmail a Correio pessoal' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ver resumo de Correio pessoal' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ler Correio pessoal agora' })).toBeNull();
  });

  it('adds an account and goes to Google only after showing what will be read', async () => {
    const goTo = vi.spyOn(browser, 'goTo').mockImplementation(() => undefined);
    const calls = mockApi({
      'GET /mail/accounts': { body: { gmailConfigured: true, accounts: [] } },
      'POST /mail/accounts': { status: 201, body: account({ authorized: false, lastSyncedAt: null }) },
      [`POST /mail/accounts/${ACCOUNT_ID}/gmail/authorization`]: { body: { authorizationUrl: 'https://accounts.example.test/consent' } },
    });
    renderWithClient(<MailAccountsPage me={ME} />);

    fireEvent.change(await screen.findByLabelText(/Nome da conta/), { target: { value: ' Pessoal ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar conta Gmail' }));

    expect(await screen.findByText(/Nunca envia outros e-mails/)).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ provider: 'GMAIL', label: 'Pessoal', ownerVisible: false });
    expect(goTo).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Continuar para a Google' }));
    await waitFor(() => expect(goTo).toHaveBeenCalledWith('https://accounts.example.test/consent'));
  });

  it('resumes the authorization of an account on the list, and asks nothing of Google when given up', async () => {
    const goTo = vi.spyOn(browser, 'goTo').mockImplementation(() => undefined);
    const calls = mockApi({
      'GET /mail/accounts': { body: { gmailConfigured: true, accounts: [account({ authorized: false, lastSyncedAt: null })] } },
      [`POST /mail/accounts/${ACCOUNT_ID}/gmail/authorization`]: { body: { authorizationUrl: 'https://accounts.example.test/consent' } },
    });
    renderWithClient(<MailAccountsPage me={ME} />);

    const connect = await screen.findByRole('button', { name: 'Ligar Gmail a Correio pessoal' });
    fireEvent.click(connect);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Voltar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    fireEvent.click(connect);
    fireEvent.click(screen.getByRole('button', { name: 'Continuar para a Google' }));
    await waitFor(() => expect(goTo).toHaveBeenCalledWith('https://accounts.example.test/consent'));
  });

  it('opens the messages of one sender from the summary, and only of that sender', async () => {
    const sender = (name: string) => ({ sender: name, messageCount: 2, totalBytes: 1048576 });
    const calls = mockApi({
      'GET /mail/accounts': { body: { gmailConfigured: true, accounts: [account()] } },
      [`GET ${SUMMARY}`]: {
        body: {
          messageCount: 4,
          oldCount: 0,
          largeAttachmentCount: 0,
          subscriptionSenders: [],
          senders: [sender('a@loja.example.test'), sender('')],
        },
      },
      [`GET /mail/accounts/${ACCOUNT_ID}/messages`]: { body: { total: 0, messages: [] } },
      [`GET /mail/accounts/${ACCOUNT_ID}/blocked-senders`]: { body: { senders: [] } },
    });
    renderWithClient(<MailAccountsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver resumo de Correio pessoal' }));

    // Messages without a sender have no group to open.
    const open = await screen.findAllByRole('button', { name: 'Abrir grupo' });
    expect(open).toHaveLength(1);
    fireEvent.click(open[0]!);
    await waitFor(() => expect(calls.some((c) => c.path.includes('sender=a%40loja.example.test'))).toBe(true));
  });

  it('says that the installation is not configured, instead of offering a form that cannot work', async () => {
    mockApi({ 'GET /mail/accounts': { body: { gmailConfigured: false, accounts: [account({ authorized: false })] } } });
    renderWithClient(<MailAccountsPage me={ME} />);

    expect(await screen.findByText(/ainda não está configurada nesta instalação/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Adicionar conta Gmail' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Ligar Gmail/ })).toBeNull();
  });

  it('asks for a read of the mailbox now', async () => {
    const calls = mockApi({
      'GET /mail/accounts': { body: { gmailConfigured: true, accounts: [account()] } },
      [`POST /mail/accounts/${ACCOUNT_ID}/sync`]: { status: 202, body: account({ syncing: true }) },
    });
    renderWithClient(<MailAccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Ler Correio pessoal agora' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/sync'))).toBe(true));
  });

  it.each([
    ['RECONNECT', /A autorização terminou/, true],
    ['REFUSED', /O Gmail recusou o pedido/, false],
    ['TEMPORARY', /A última leitura falhou/, false],
  ] as const)('explains a read that stopped (%s), and offers to connect again only when that helps', async (syncError, text, reconnect) => {
    mockApi({ 'GET /mail/accounts': { body: { gmailConfigured: true, accounts: [account({ syncError })] } } });
    renderWithClient(<MailAccountsPage me={ME} />);

    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ligar Gmail a Correio pessoal' }) !== null).toBe(reconnect);
  });

  it('lets only the holder change who sees the account', async () => {
    const calls = mockApi({
      'GET /mail/accounts': {
        body: {
          gmailConfigured: true,
          accounts: [account(), account({ id: 'outra', label: 'De outra pessoa', isHolder: false, ownerVisible: true })],
        },
      },
      [`PATCH /mail/accounts/${ACCOUNT_ID}/owner-visible`]: { body: account({ ownerVisible: true }) },
    });
    renderWithClient(<MailAccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('checkbox', { name: 'O proprietário vê Correio pessoal' }));

    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ ownerVisible: true }));
    expect(screen.queryByRole('checkbox', { name: 'O proprietário vê De outra pessoa' })).toBeNull();
  });

  it('offers no change to a read-only member', async () => {
    mockApi({
      'GET /mail/accounts': { body: { gmailConfigured: true, accounts: [account()] } },
      [`GET ${SUMMARY}`]: { body: { messageCount: 0, oldCount: 0, largeAttachmentCount: 0, subscriptionSenders: [], senders: [] } },
      [`GET /mail/accounts/${ACCOUNT_ID}/messages`]: { body: { total: 0, messages: [] } },
    });
    renderWithClient(<MailAccountsPage me={{ ...ME, readOnly: true }} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Ver resumo de Correio pessoal' }));

    await screen.findByRole('button', { name: 'Pesquisar' });
    for (const name of [/Adicionar conta/, /agora$/, /^Desligar/, /Pré-visualizar/])
      expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByText('Limpar em lote')).toBeNull();
  });

  it('shows a failure message when the accounts cannot be loaded', async () => {
    mockApi({ 'GET /mail/accounts': { status: 500, body: { title: 'Erro', status: 500 } } });
    renderWithClient(<MailAccountsPage me={ME} />);

    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
