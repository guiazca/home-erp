// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { MailUnsubscribePreview } from './MailUnsubscribePreview';
import { mockApi, renderWithClient } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT_ID = '22222222-2222-4222-8222-222222222222';
const PREVIEW = `/mail/accounts/${ACCOUNT_ID}/unsubscribe-preview`;

const choose = (sender: string) => {
  fireEvent.change(screen.getByRole('textbox', { name: 'Remetente' }), { target: { value: sender } });
  fireEvent.click(screen.getByRole('button', { name: 'Pré-visualizar cancelamento' }));
};

describe('MailUnsubscribePreview', () => {
  it('shows only the host of a safe https unsubscribe link and says nothing was sent', async () => {
    const calls = mockApi({
      [`GET ${PREVIEW}`]: {
        body: {
          sender: 'news@shop.test',
          basedOnMessageCount: 3,
          target: { kind: 'https', url: 'https://shop.test/unsubscribe?token=secret', oneClick: true },
        },
      },
    });
    renderWithClient(<MailUnsubscribePreview accountId={ACCOUNT_ID} />);

    choose('news@shop.test');

    expect(
      await screen.findByText('Método: um clique. A aplicação faz o pedido de cancelamento a shop.test. Ainda não foi enviado nada.'),
    ).toBeTruthy();
    expect(screen.queryByText(/secret/)).toBeNull();
    expect(calls[0]?.path).toContain('sender=news%40shop.test');
  });

  it('shows the whole message before sending it, and says it went by e-mail afterwards', async () => {
    const calls = mockApi({
      [`POST /mail/accounts/${ACCOUNT_ID}/unsubscribe`]: { body: { requested: true, method: 'EMAIL' } },
      [`GET ${PREVIEW}`]: {
        body: {
          sender: 'news@shop.test',
          basedOnMessageCount: 1,
          target: { kind: 'mailto', address: 'leave@shop.test', subject: 'stop 42', body: null, pageUrl: 'https://shop.test/u' },
        },
      },
    });
    renderWithClient(<MailUnsubscribePreview accountId={ACCOUNT_ID} />);

    choose('news@shop.test');

    expect(
      await screen.findByText(
        'Método: e-mail de cancelamento. A aplicação envia a mensagem abaixo para leave@shop.test, a partir da sua caixa. Ainda não foi enviado nada.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('stop 42')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Abrir a página de cancelamento' }).getAttribute('href')).toBe('https://shop.test/u');
    expect(calls.some((call) => call.method === 'POST')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Enviar e-mail de cancelamento' }));

    expect(await screen.findByText(/^E-mail de cancelamento enviado para leave@shop.test/)).toBeTruthy();
    expect(screen.queryByText(/Ainda não foi enviado nada/)).toBeNull();
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({
      sender: 'news@shop.test',
      basedOnMessageCount: 1,
      address: 'leave@shop.test',
    });
  });

  it('explains when the sender offers no safe way to cancel', async () => {
    mockApi({
      [`GET ${PREVIEW}`]: {
        body: { sender: 'x@y.test', basedOnMessageCount: 0, target: { kind: 'none', reason: 'no-header' } },
      },
    });
    renderWithClient(<MailUnsubscribePreview accountId={ACCOUNT_ID} />);

    choose('x@y.test');

    expect(await screen.findByText('Este remetente não indica uma forma segura de cancelar. O que resta é bloqueá-lo.')).toBeTruthy();
  });

  it('asks for a sender before calling the API', () => {
    const calls = mockApi({});
    renderWithClient(<MailUnsubscribePreview accountId={ACCOUNT_ID} />);

    fireEvent.click(screen.getByRole('button', { name: 'Pré-visualizar cancelamento' }));

    expect(calls).toHaveLength(0);
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('shows a failure message when the preview fails', async () => {
    mockApi({ [`GET ${PREVIEW}`]: { status: 500, body: { title: 'Erro', status: 500 } } });
    renderWithClient(<MailUnsubscribePreview accountId={ACCOUNT_ID} />);

    choose('news@shop.test');

    expect(await screen.findByText('Não foi possível pré-visualizar o cancelamento. Tente de novo.')).toBeTruthy();
  });
});

describe('MailUnsubscribePreview confirmation', () => {
  const SENDER = 'news@shop.test';
  const PREVIEW_BODY = {
    sender: SENDER,
    basedOnMessageCount: 3,
    target: { kind: 'https', url: 'https://shop.test/unsubscribe?token=secret', oneClick: true },
  };
  const REQUEST = `POST /mail/accounts/${ACCOUNT_ID}/unsubscribe`;

  const previewThenConfirm = async () => {
    mockApi({ [`GET ${PREVIEW}`]: { body: PREVIEW_BODY } });
    renderWithClient(<MailUnsubscribePreview accountId={ACCOUNT_ID} />);
    choose(SENDER);
    return screen.findByRole('button', { name: 'Confirmar cancelamento' });
  };

  it('offers no confirmation until a safe https link has been previewed', () => {
    mockApi({});
    renderWithClient(<MailUnsubscribePreview accountId={ACCOUNT_ID} />);

    expect(screen.queryByRole('button', { name: 'Confirmar cancelamento' })).toBeNull();
  });

  it('offers the page instead of a confirmation when the sender has no one-click cancellation', async () => {
    mockApi({ [`GET ${PREVIEW}`]: { body: { ...PREVIEW_BODY, target: { ...PREVIEW_BODY.target, oneClick: false } } } });
    renderWithClient(<MailUnsubscribePreview accountId={ACCOUNT_ID} />);
    choose(SENDER);

    const link = await screen.findByRole('link', { name: 'Abrir a página de cancelamento' });
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.queryByRole('button', { name: 'Confirmar cancelamento' })).toBeNull();
  });

  it('sends the sender, the previewed count and the host, never the link', async () => {
    const confirm = await previewThenConfirm();
    const calls = mockApi({ [REQUEST]: { body: { requested: true, method: 'ONE_CLICK' } } });

    fireEvent.click(confirm);

    expect(
      await screen.findByText('Cancelamento pedido num clique a shop.test. O remetente pode demorar alguns dias a cumprir.'),
    ).toBeTruthy();
    const sent = calls.at(-1);
    expect(sent?.path).toContain(`sender=${encodeURIComponent(SENDER)}`);
    expect(sent?.body).toEqual({ sender: SENDER, basedOnMessageCount: 3, host: 'shop.test' });
    expect(JSON.stringify(sent?.body)).not.toContain('secret');
  });

  it('clears the confirmation result when a new preview is asked', async () => {
    const confirm = await previewThenConfirm();
    mockApi({
      [REQUEST]: { body: { requested: true, method: 'ONE_CLICK' } },
      [`GET ${PREVIEW}`]: { body: PREVIEW_BODY },
    });

    fireEvent.click(confirm);
    expect(
      await screen.findByText('Cancelamento pedido num clique a shop.test. O remetente pode demorar alguns dias a cumprir.'),
    ).toBeTruthy();

    choose('outro@shop.test');

    await waitFor(() => expect(screen.queryByText(/Cancelamento pedido/)).toBeNull());
  });

  it('says so when the feature is off in this installation', async () => {
    const confirm = await previewThenConfirm();
    mockApi({ [REQUEST]: { status: 503, body: { title: 'Indisponível', status: 503 } } });

    fireEvent.click(confirm);

    expect(await screen.findByText('O cancelamento de subscrições não está ativo nesta instalação. Nada foi enviado.')).toBeTruthy();
  });

  it('asks for a new preview when the sender changed since it was shown', async () => {
    const confirm = await previewThenConfirm();
    mockApi({ [REQUEST]: { status: 409, body: { title: 'Conflito', status: 409 } } });

    fireEvent.click(confirm);

    expect(await screen.findByText('O remetente já não corresponde à pré-visualização. Pré-visualize de novo.')).toBeTruthy();
  });

  it('reports a failed request without claiming the subscription ended', async () => {
    const confirm = await previewThenConfirm();
    mockApi({ [REQUEST]: { status: 502, body: { title: 'Erro', status: 502 } } });

    fireEvent.click(confirm);

    expect(
      await screen.findByText('Não foi possível fazer o pedido de cancelamento. Nada foi confirmado; pode tentar de novo.'),
    ).toBeTruthy();
  });
});

describe('MailUnsubscribePreview blocking', () => {
  it('offers the block when there is no way to cancel, says what it does, and can undo it', async () => {
    const BLOCKED = `/mail/accounts/${ACCOUNT_ID}/blocked-senders`;
    let senders: { sender: string; blockedAt: string }[] = [];
    mockApi({
      [`GET ${PREVIEW}`]: { body: { sender: 'x@y.test', basedOnMessageCount: 0, target: { kind: 'none', reason: 'no-header' } } },
      [`GET ${BLOCKED}`]: () => ({ body: { senders } }),
      [`POST ${BLOCKED}`]: (call) => {
        senders = [{ ...(call.body as { sender: string }), blockedAt: '2026-12-30T08:00:00.000Z' }];
        return { status: 204 };
      },
      [`DELETE ${BLOCKED}`]: () => {
        senders = [];
        return { status: 204 };
      },
    });
    renderWithClient(<MailUnsubscribePreview accountId={ACCOUNT_ID} />);
    choose('x@y.test');

    const block = await screen.findByRole('button', { name: 'Bloquear x@y.test' });
    expect(screen.getByText(/Bloquear não cancela a subscrição nem avisa o remetente/)).toBeTruthy();
    fireEvent.click(block);

    expect(await screen.findByText('x@y.test está bloqueado: as mensagens novas vão para o lixo.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Desbloquear x@y.test' }));
    expect(await screen.findByRole('button', { name: 'Bloquear x@y.test' })).toBeTruthy();
  });
});
