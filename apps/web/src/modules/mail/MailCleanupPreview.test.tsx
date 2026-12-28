// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { MailCleanupPreview } from './MailCleanupPreview';
import { mockApi, renderWithClient } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT_ID = '22222222-2222-4222-8222-222222222222';
const PREVIEW = `/mail/accounts/${ACCOUNT_ID}/cleanup-preview`;

const plan = (messageCount: number, totalBytes: number) => ({
  action: 'move-to-trash',
  requiresConfirmation: true,
  providerMessageIds: messageCount > 0 ? ['m1', 'm2'].slice(0, messageCount) : [],
  accountIds: messageCount > 0 ? [ACCOUNT_ID] : [],
  messageCount,
  totalBytes,
});

describe('MailCleanupPreview', () => {
  it('sends the chosen criteria and shows how many messages and megabytes would move to the trash', async () => {
    const calls = mockApi({ [`GET ${PREVIEW}`]: { body: plan(2, 2097152) } });
    renderWithClient(<MailCleanupPreview accountId={ACCOUNT_ID} />);

    fireEvent.change(screen.getByRole('textbox', { name: 'Remetentes, separados por vírgula' }), {
      target: { value: 'a@x.test, b@x.test' },
    });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Mais antigas que (dias)' }), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Só com anexos grandes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pré-visualizar' }));

    expect(await screen.findByText('2 mensagens (2,0 MB) seriam movidas para o lixo. Nada foi alterado.')).toBeTruthy();
    const path = calls.at(-1)?.path ?? '';
    expect(path).toContain('senders=a%40x.test%2Cb%40x.test');
    expect(path).toContain('olderThanDays=30');
    expect(path).toContain('onlyLargeAttachments=true');
  });

  it('says so when nothing would move, and sends no criteria when none were chosen', async () => {
    const calls = mockApi({ [`GET ${PREVIEW}`]: { body: plan(0, 0) } });
    renderWithClient(<MailCleanupPreview accountId={ACCOUNT_ID} />);

    fireEvent.click(screen.getByRole('button', { name: 'Pré-visualizar' }));

    expect(await screen.findByText('Nenhuma mensagem seria movida.')).toBeTruthy();
    expect(calls.at(-1)?.path).toBe(PREVIEW);
  });

  it('shows a failure message when the preview fails', async () => {
    mockApi({ [`GET ${PREVIEW}`]: { status: 500, body: { title: 'Erro', status: 500 } } });
    renderWithClient(<MailCleanupPreview accountId={ACCOUNT_ID} />);

    fireEvent.click(screen.getByRole('button', { name: 'Pré-visualizar' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});

describe('MailCleanupPreview: confirmed move to the trash (ADR-0055, emenda 28/12/2026)', () => {
  const CLEANUP = `/mail/accounts/${ACCOUNT_ID}/cleanup`;

  const previewTwo = async () => {
    mockApi({ [`GET ${PREVIEW}`]: { body: plan(2, 2097152) } });
    renderWithClient(<MailCleanupPreview accountId={ACCOUNT_ID} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Remetentes, separados por vírgula' }), {
      target: { value: 'a@x.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pré-visualizar' }));
    await screen.findByText('2 mensagens (2,0 MB) seriam movidas para o lixo. Nada foi alterado.');
  };

  it('asks for confirmation with the previewed count and size, and only then moves the messages', async () => {
    await previewTwo();
    const calls = mockApi({ [`POST ${CLEANUP}`]: { body: { trashed: 2 } } });

    fireEvent.click(screen.getByRole('button', { name: 'Mover para o lixo' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Mover 2 mensagens para o lixo?')).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e mover' }));

    expect(await screen.findByText('2 mensagens movidas para o lixo.')).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.path).toContain(`${CLEANUP}?`);
    expect(post?.path).toContain('senders=a%40x.test');
    expect(post?.body).toEqual({ messageCount: 2, totalBytes: 2097152 });
  });

  it('moves nothing when the user backs out of the dialog', async () => {
    await previewTwo();
    const calls = mockApi({ [`POST ${CLEANUP}`]: { body: { trashed: 2 } } });

    fireEvent.click(screen.getByRole('button', { name: 'Mover para o lixo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Voltar' }));

    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('tells the user to preview again when the mailbox no longer matches the confirmed count', async () => {
    await previewTwo();
    mockApi({ [`POST ${CLEANUP}`]: { status: 409, body: { title: 'Conflito', status: 409 } } });

    fireEvent.click(screen.getByRole('button', { name: 'Mover para o lixo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar e mover' }));

    expect(await screen.findByText('A pré-visualização já não corresponde. Pré-visualize de novo.')).toBeTruthy();
  });
});
