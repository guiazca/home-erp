// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { MailTrashConfirm } from './MailTrashConfirm';
import { mockApi, renderWithClient } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT_ID = '22222222-2222-4222-8222-222222222222';
const PREVIEW = `/mail/accounts/${ACCOUNT_ID}/cleanup-preview`;
const TRASH = `/mail/accounts/${ACCOUNT_ID}/cleanup`;

const plan = (messageCount: number, totalBytes: number) => ({
  action: 'move-to-trash',
  requiresConfirmation: true,
  providerMessageIds: ['m1'].slice(0, messageCount),
  accountIds: [ACCOUNT_ID],
  messageCount,
  totalBytes,
  remainingCount: 0,
});

describe('MailTrashConfirm', () => {
  it('previews first and moves nothing until the user confirms with the previewed count and size', async () => {
    const calls = mockApi({
      [`GET ${PREVIEW}`]: { body: plan(1, 1048576) },
      [`POST ${TRASH}`]: { body: { trashed: 1 } },
    });
    renderWithClient(<MailTrashConfirm accountId={ACCOUNT_ID} criteria={{ messageIds: ['m1'] }} label="Apagar esta mensagem" />);

    fireEvent.click(screen.getByRole('button', { name: 'Apagar esta mensagem' }));
    expect(await screen.findByText('1 mensagem (1,0 MB) será movida para o lixo. Não é apagada para sempre.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar: mover para o lixo' }));
    expect(await screen.findByText('1 mensagem movida para o lixo.')).toBeTruthy();

    const post = calls.find((c) => c.method === 'POST');
    expect(post?.path).toContain('ids=m1');
    expect(post?.body).toEqual({ messageCount: 1, totalBytes: 1048576 });
  });

  it('moves nothing when the person gives up after the preview', async () => {
    const calls = mockApi({ [`GET ${PREVIEW}`]: { body: plan(1, 1048576) } });
    renderWithClient(<MailTrashConfirm accountId={ACCOUNT_ID} criteria={{ messageIds: ['m1'] }} label="Apagar esta mensagem" />);

    fireEvent.click(screen.getByRole('button', { name: 'Apagar esta mensagem' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByRole('button', { name: 'Confirmar: mover para o lixo' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Apagar esta mensagem' })).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('says so and does not offer the move when nothing would be moved', async () => {
    mockApi({ [`GET ${PREVIEW}`]: { body: plan(0, 0) } });
    renderWithClient(<MailTrashConfirm accountId={ACCOUNT_ID} criteria={{ senders: ['x@example.test'] }} label="Apagar" />);

    fireEvent.click(screen.getByRole('button', { name: 'Apagar' }));
    expect(await screen.findByText('Nenhuma mensagem corresponde.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirmar: mover para o lixo' })).toBeNull();
  });

  it('shows the mismatch message when the list changed since the preview', async () => {
    mockApi({
      [`GET ${PREVIEW}`]: { body: plan(1, 100) },
      [`POST ${TRASH}`]: { status: 409, body: { status: 409, messageCode: 'MAIL_CLEANUP_CONFIRMATION_MISMATCH' } },
    });
    renderWithClient(<MailTrashConfirm accountId={ACCOUNT_ID} criteria={{ senders: ['a@x.test'] }} label="Apagar" />);

    fireEvent.click(screen.getByRole('button', { name: 'Apagar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar: mover para o lixo' }));
    expect(await screen.findByText('A caixa de correio já não corresponde à pré-visualização. Pré-visualize de novo.')).toBeTruthy();
  });
});
