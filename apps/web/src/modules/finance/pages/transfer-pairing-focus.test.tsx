// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, type Me } from '../../../lib/api';
import { TransferPairingPage } from './TransferPairingPage';

// The pairing warning opens from a button: focus must move into it, and back to the button on cancel (UI-013).
const me = { household: { locale: 'pt-PT' } } as Me;

const side = (transactionId: string, accountName: string, amount: string) => ({
  transactionId,
  description: `Transferência ${accountName}`,
  date: '2026-11-20',
  accountName,
  amount,
  currency: 'EUR',
});

const candidates = {
  period: { from: '2026-11-01', to: '2026-11-30' },
  truncated: false,
  limit: 2000,
  boundaryPairs: 0,
  crossCurrencyNote: 'nota',
  candidates: [
    {
      debit: side('t-debit', 'Conta A', '-100.00'),
      credit: side('t-credit', 'Conta B', '100.00'),
      crossCurrency: false,
      ambiguous: false,
    },
  ],
};

/** The same pair, but the credit side is a card payment with one statement to settle. */
const cardCandidates = {
  ...candidates,
  candidates: [
    {
      ...candidates.candidates[0]!,
      cardPayment: {
        cardId: 'card-1',
        cardName: 'Cartão Ficticio',
        statements: [{ id: 'st-1', closingDate: '2026-10-25', dueDate: '2026-11-08', outstanding: '100.00' }],
        suggestedStatementId: 'st-1',
      },
    },
  ],
};

function show(data: typeof candidates = candidates) {
  vi.spyOn(api, 'get').mockResolvedValue(data);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TransferPairingPage me={me} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('pairing confirmation takes the focus (UI-013)', () => {
  it('moves the focus to the warning when «Confirmar: é uma transferência» opens it', async () => {
    show();
    const trigger = await screen.findByRole('button', { name: 'Confirmar: é uma transferência' });
    trigger.focus();
    fireEvent.click(trigger);
    const warning = await screen.findByRole('alert');
    await waitFor(() => expect(document.activeElement).toBe(warning));
  });

  it('moves the focus back to «Confirmar: é uma transferência» when the pairing is cancelled', async () => {
    show();
    const trigger = await screen.findByRole('button', { name: 'Confirmar: é uma transferência' });
    trigger.focus();
    fireEvent.click(trigger);
    const cancel = await screen.findByRole('button', { name: 'Cancelar' });
    cancel.focus();
    fireEvent.click(cancel);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Confirmar: é uma transferência' })));
  });

  it('moves the focus to the warning when «Confirmar: é o pagamento da fatura» opens it', async () => {
    show(cardCandidates);
    const trigger = await screen.findByRole('button', { name: 'Confirmar: é o pagamento da fatura' });
    trigger.focus();
    fireEvent.click(trigger);
    const warning = await screen.findByRole('alert');
    await waitFor(() => expect(document.activeElement).toBe(warning));
  });

  it('moves the focus back to «Confirmar: é o pagamento da fatura» when the payment is cancelled', async () => {
    show(cardCandidates);
    const trigger = await screen.findByRole('button', { name: 'Confirmar: é o pagamento da fatura' });
    trigger.focus();
    fireEvent.click(trigger);
    const cancel = await screen.findByRole('button', { name: 'Cancelar' });
    cancel.focus();
    fireEvent.click(cancel);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Confirmar: é o pagamento da fatura' })));
  });

  it('moves the focus to the page heading after the pairing succeeds, when the row disappears', async () => {
    // The refetch after the pairing no longer lists the pair: the row and the focused button go away.
    vi.spyOn(api, 'get')
      .mockResolvedValueOnce(candidates)
      .mockResolvedValue({ ...candidates, candidates: [] });
    vi.spyOn(api, 'post').mockResolvedValue({});
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TransferPairingPage me={me} />
      </QueryClientProvider>,
    );
    const trigger = await screen.findByRole('button', { name: 'Confirmar: é uma transferência' });
    fireEvent.click(trigger);
    const pair = await screen.findByRole('button', { name: 'Emparelhar' });
    pair.focus();
    fireEvent.click(pair);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Emparelhar' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 })));
  });
});
