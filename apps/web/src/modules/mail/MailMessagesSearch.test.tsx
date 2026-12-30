// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MailMessagesSearch } from './MailMessagesSearch';
import { mockApi, renderWithClient } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT_ID = '22222222-2222-4222-8222-222222222222';
const MESSAGES = `/mail/accounts/${ACCOUNT_ID}/messages`;

const listing = {
  total: 1,
  messages: [
    {
      providerMessageId: 'm1',
      sender: 'news@loja.example.test',
      subject: 'Promoção sintética',
      receivedAt: '2026-12-01T10:00:00.000Z',
      sizeBytes: 2097152,
      hasAttachments: true,
      attachmentBytes: 2097152,
      isSubscription: true,
      isOld: false,
      hasLargeAttachment: true,
    },
  ],
};

describe('MailMessagesSearch', () => {
  it('sends the text and the chosen filters, and lists the matching messages', async () => {
    const calls = mockApi({ [`GET ${MESSAGES}`]: { body: listing } });
    renderWithClient(<MailMessagesSearch accountId={ACCOUNT_ID} />);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Texto a procurar' }), { target: { value: '  promoção  ' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Só remetentes com subscrição' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pesquisar' }));

    const table = await screen.findByRole('table', { name: 'Resultados da pesquisa' });
    expect(within(table).getByText('news@loja.example.test')).toBeTruthy();
    expect(within(table).getByText('Promoção sintética')).toBeTruthy();
    expect(within(table).getByText('2,0 MB')).toBeTruthy();
    expect(screen.getByText('1 resultado')).toBeTruthy();

    const last = calls.at(-1);
    expect(last?.path).toContain(`${MESSAGES}?`);
    expect(last?.path).toContain('text=promo%C3%A7%C3%A3o');
    expect(last?.path).toContain('onlySubscriptions=true');
    expect(last?.path).not.toContain('onlyOld');
  });

  it.each([
    ['Só mensagens antigas', 'onlyOld'],
    ['Só com anexos grandes', 'onlyLargeAttachments'],
  ])('asks only for what the box «%s» says', async (box, parameter) => {
    const calls = mockApi({ [`GET ${MESSAGES}`]: { body: listing } });
    renderWithClient(<MailMessagesSearch accountId={ACCOUNT_ID} />);

    fireEvent.click(screen.getByRole('checkbox', { name: box }));
    fireEvent.click(screen.getByRole('button', { name: 'Pesquisar' }));

    await waitFor(() => expect(calls.at(-1)?.path).toBe(`${MESSAGES}?limit=20&${parameter}=true`));
  });

  it('shows a page at a time and adds the next one below, with the same filters', async () => {
    const page = (from: number, count: number) => ({
      total: 23,
      messages: Array.from({ length: count }, (_, n) => ({
        ...listing.messages[0],
        providerMessageId: `m${from + n}`,
        subject: `Mensagem sintética ${from + n}`,
      })),
    });
    const calls = mockApi({
      [`GET ${MESSAGES}?limit=20`]: { body: page(1, 20) },
      [`GET ${MESSAGES}?limit=20&onlyOld=true`]: { body: page(1, 20) },
      [`GET ${MESSAGES}?offset=20&limit=20&onlyOld=true`]: { body: page(21, 3) },
    });
    renderWithClient(<MailMessagesSearch accountId={ACCOUNT_ID} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Só mensagens antigas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pesquisar' }));
    await waitFor(() => expect(calls.at(-1)?.path).toContain('onlyOld=true'));

    expect(await screen.findByText('A mostrar 20 de 23 mensagens.')).toBeTruthy();
    expect(screen.queryByText('Mensagem sintética 21')).toBeNull();
    const more = screen.getByRole<HTMLButtonElement>('button', { name: 'Carregar mais' });
    await waitFor(() => expect(more.disabled).toBe(false));
    fireEvent.click(more);

    expect(await screen.findByText('Mensagem sintética 23')).toBeTruthy();
    expect(screen.getByText('Mensagem sintética 1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
  });

  it('sends no filter parameters when the search is empty', async () => {
    const calls = mockApi({ [`GET ${MESSAGES}`]: { body: { total: 0, messages: [] } } });
    renderWithClient(<MailMessagesSearch accountId={ACCOUNT_ID} />);

    fireEvent.click(screen.getByRole('button', { name: 'Pesquisar' }));

    expect(await screen.findByText('Nenhuma mensagem corresponde a esta pesquisa.')).toBeTruthy();
    expect(calls.at(-1)?.path).toBe(`${MESSAGES}?limit=20`);
  });

  it('shows a failure message when the search fails', async () => {
    mockApi({ [`GET ${MESSAGES}`]: { status: 500, body: { title: 'Erro', status: 500 } } });
    renderWithClient(<MailMessagesSearch accountId={ACCOUNT_ID} />);

    fireEvent.click(screen.getByRole('button', { name: 'Pesquisar' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
