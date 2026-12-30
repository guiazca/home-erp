// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { MailSenderGroup } from './MailSenderGroup';
import { mockApi, renderWithClient } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT_ID = '22222222-2222-4222-8222-222222222222';
const SENDER = 'notifications@github.example.test';
const MESSAGES = `/mail/accounts/${ACCOUNT_ID}/messages`;
const TEXT = `/mail/accounts/${ACCOUNT_ID}/messages/g1/text`;
const PREVIEW = `/mail/accounts/${ACCOUNT_ID}/cleanup-preview`;

const message = (id: string, sender: string, subject: string) => ({
  providerMessageId: id,
  sender,
  subject,
  receivedAt: '2026-12-10T00:00:00.000Z',
  sizeBytes: 2048,
  hasAttachments: false,
  attachmentBytes: 0,
  isSubscription: false,
  isOld: false,
  hasLargeAttachment: false,
});

describe('MailSenderGroup', () => {
  it('asks the server for this sender only, and lists what it returns', async () => {
    const calls = mockApi({
      [`GET ${MESSAGES}`]: {
        body: {
          total: 1,
          messages: [message('g1', SENDER, 'Build falhou')],
        },
      },
    });
    renderWithClient(<MailSenderGroup writable accountId={ACCOUNT_ID} sender={SENDER} onBack={() => {}} />);

    expect(await screen.findByText('Build falhou')).toBeTruthy();
    expect(calls.at(-1)?.path).toContain(`sender=${encodeURIComponent(SENDER)}`);
  });

  it('loads the next page when the group is larger than one page', async () => {
    const calls = mockApi({ [`GET ${MESSAGES}`]: { body: { total: 2, messages: [message('g1', SENDER, 'Build falhou')] } } });
    renderWithClient(<MailSenderGroup writable accountId={ACCOUNT_ID} sender={SENDER} onBack={() => {}} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Carregar mais' }));

    await waitFor(() => expect(calls.some((c) => c.path.includes('offset=1'))).toBe(true));
  });

  it('reads a message text as plain text, without rendering markup', async () => {
    mockApi({
      [`GET ${MESSAGES}`]: { body: { total: 1, messages: [message('g1', SENDER, 'Build falhou')] } },
      [`GET ${TEXT}`]: { body: { ...message('g1', SENDER, 'Build falhou'), text: '<img src=x onerror=alert(1)> texto', truncated: false } },
    });
    renderWithClient(<MailSenderGroup writable accountId={ACCOUNT_ID} sender={SENDER} onBack={() => {}} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Ver detalhes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ler texto' }));

    const pre = await screen.findByText((_, element) => element?.tagName === 'PRE');
    expect(pre.textContent).toContain('<img src=x onerror=alert(1)> texto');
    expect(pre.querySelector('img')).toBeNull();
  });

  it('previews the deletion of one message by its id, and sends nothing before confirmation', async () => {
    const calls = mockApi({
      [`GET ${MESSAGES}`]: { body: { total: 1, messages: [message('g1', SENDER, 'Build falhou')] } },
      [`GET ${PREVIEW}`]: {
        body: {
          action: 'move-to-trash',
          requiresConfirmation: true,
          providerMessageIds: ['g1'],
          accountIds: [ACCOUNT_ID],
          messageCount: 1,
          totalBytes: 2048,
        },
      },
    });
    renderWithClient(<MailSenderGroup writable accountId={ACCOUNT_ID} sender={SENDER} onBack={() => {}} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Ver detalhes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Apagar esta mensagem' }));

    await screen.findByText(/será movida para o lixo/);
    const preview = calls.find((c) => c.path.startsWith(PREVIEW));
    expect(preview?.path).toContain('ids=g1');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });
});
