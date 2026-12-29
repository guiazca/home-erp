// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { MailBatchCleanup } from './MailBatchCleanup';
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
  remainingCount: 0,
});

describe('MailBatchCleanup', () => {
  const choose = () => {
    fireEvent.change(screen.getByRole('textbox', { name: 'Remetentes, separados por vírgula' }), {
      target: { value: 'a@x.test, b@x.test' },
    });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Mais antigas que (dias)' }), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Só com anexos grandes' }));
  };

  it('previews the chosen criteria and moves them only after the confirmation, with the count and size shown', async () => {
    const calls = mockApi({
      [`GET ${PREVIEW}`]: { body: { ...plan(2, 2097152), remainingCount: 40 } },
      [`POST /mail/accounts/${ACCOUNT_ID}/cleanup`]: { body: { trashed: 2 } },
    });
    renderWithClient(<MailBatchCleanup accountId={ACCOUNT_ID} />);
    choose();
    fireEvent.click(screen.getByRole('button', { name: 'Pré-visualizar' }));

    expect(await screen.findByText(/^2 mensagens \(2,0 MB\) serão movidas para o lixo/)).toBeTruthy();
    expect(screen.getByText(/^Ficam 40 mensagens para a limpeza seguinte/)).toBeTruthy();
    const path = calls.at(-1)?.path ?? '';
    expect(path).toContain('senders=a%40x.test%2Cb%40x.test');
    expect(path).toContain('olderThanDays=30');
    expect(path).toContain('onlyLargeAttachments=true');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar: mover para o lixo' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ messageCount: 2, totalBytes: 2097152 }));
    expect(await screen.findByText('2 mensagens movidas para o lixo.')).toBeTruthy();
  });

  it('drops a preview when the criteria change, so nothing else is confirmed by mistake', async () => {
    mockApi({ [`GET ${PREVIEW}`]: { body: plan(2, 2097152) } });
    renderWithClient(<MailBatchCleanup accountId={ACCOUNT_ID} />);
    choose();
    fireEvent.click(screen.getByRole('button', { name: 'Pré-visualizar' }));
    await screen.findByRole('button', { name: 'Confirmar: mover para o lixo' });

    fireEvent.click(screen.getByRole('checkbox', { name: 'Só com anexos grandes' }));

    expect(screen.queryByRole('button', { name: 'Confirmar: mover para o lixo' })).toBeNull();
  });

  it('offers no preview without criteria, nor with an age it would have to ignore', () => {
    renderWithClient(<MailBatchCleanup accountId={ACCOUNT_ID} />);
    expect(screen.getByText('Escolha pelo menos um critério.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pré-visualizar' })).toBeNull();

    choose();
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Mais antigas que (dias)' }), { target: { value: '99999' } });
    expect(screen.getByRole('alert').textContent).toContain('entre 1 e 3650');
    expect(screen.queryByRole('button', { name: 'Pré-visualizar' })).toBeNull();
  });
});
