// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { BenefitCardsPage } from './BenefitCardsPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';
import type { BenefitOverview } from '../../../lib/benefits';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FAILED = { status: 500, body: { title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' } };

const card = (over: Partial<BenefitOverview['cards'][number]> = {}): BenefitOverview['cards'][number] => ({
  id: 'c1',
  name: 'Refeição A',
  currency: 'EUR',
  country: 'PT',
  issuerName: 'Emissor Fictício',
  lastFour: '1234',
  holderPersonId: null,
  status: 'ACTIVE',
  notes: null,
  openingBalance: '0.000000',
  hasMovements: false,
  balance: '120.000000',
  expectedTopUp: { amount: '180.000000', day: 5 },
  month: { topUps: '0.000000', spent: '0.000000', topUpDifference: '-180.000000' },
  validity: { withoutValidity: '0', scheduled: [], expiringSoon: [], expired: '0', alert: false },
  validityAlertDays: 30,
  ...over,
});

const overviewWith = (cards: BenefitOverview['cards']): BenefitOverview => ({
  period: { from: '2026-11-01', to: '2026-11-30' },
  cards,
  totalsByCurrency: [],
  monthByCategory: [],
});

const movement = (over: Record<string, unknown> = {}) => ({
  transactionId: 't1',
  date: '2026-12-11',
  kind: 'BENEFIT_LOAD',
  status: 'CLEARED',
  description: 'Carregamento de dezembro',
  category: null,
  amount: '180.000000',
  balanceAfter: '180.000000',
  reversalOfId: null,
  reversibleAmount: '0.000000',
  otherPayments: [],
  ...over,
});

const baseRoutes = (cards: BenefitOverview['cards'], movements: unknown[] = []) => ({
  'GET /finance/benefit-cards': { body: overviewWith(cards) },
  'GET /people': { body: [] },
  'GET /finance/benefit-cards/c1/movements': { body: { movements } },
  'GET /finance/benefit-cards/c1/top-up-matches': { body: { cardId: 'c1', currency: 'EUR', matches: [] } },
});

const find = (calls: FetchCall[], method: string, path: string) => calls.find((c) => c.method === method && c.path === path);

describe('benefit cards list: what the screen says when there is nothing or the read fails', () => {
  it('says there are no meal cards yet, and invites the first one', async () => {
    mockApi(baseRoutes([]));
    renderWithClient(<BenefitCardsPage me={ME} />);

    expect(await screen.findByText('Ainda não há cartões alimentação.')).toBeTruthy();
    expect(screen.getByText('Crie um para registar carregamentos e compras.')).toBeTruthy();
  });

  it('says a chosen person has no cards, and asks the server only for that person', async () => {
    const calls = mockApi({
      ...baseRoutes([card()]),
      'GET /people': {
        body: [
          {
            id: 'p1',
            displayName: 'Ana Sintética',
            isActive: true,
            hasLogin: false,
            isMe: false,
            role: null,
            heldAccounts: 0,
            contracts: 0,
            relationship: null,
          },
        ],
      },
      'GET /finance/benefit-cards?holderPersonId=p1': { body: overviewWith([]) },
    });
    renderWithClient(<BenefitCardsPage me={ME} />);

    await screen.findByRole('button', { name: /Refeição A/ });
    fireEvent.change(screen.getByLabelText('Ver cartões de'), { target: { value: 'p1' } });

    expect(await screen.findByText('Esta pessoa não tem cartões.')).toBeTruthy();
    expect(find(calls, 'GET', '/finance/benefit-cards?holderPersonId=p1')).toBeDefined();
  });

  it('shows the server reason when the cards cannot be read, not an empty list', async () => {
    mockApi({ ...baseRoutes([]), 'GET /finance/benefit-cards': FAILED });
    renderWithClient(<BenefitCardsPage me={ME} />);

    expect((await screen.findByRole('alert')).textContent).toContain('Falha fictícia do servidor.');
    expect(screen.queryByText('Ainda não há cartões alimentação.')).toBeNull();
  });

  it('warns about a negative balance, and marks the amount', async () => {
    mockApi(baseRoutes([card({ balance: '-5.000000' })]));
    renderWithClient(<BenefitCardsPage me={ME} />);

    const button = await screen.findByRole('button', { name: /Refeição A/ });
    const row = button.closest('tr')!;
    expect(within(row).getByText('Saldo negativo: verifique os movimentos')).toBeTruthy();
    expect(row.querySelector('td.num')!.className).toContain('negative');
  });
});

describe('archive and reactivate a card, with a confirmation first', () => {
  it('asks before archiving, and archives only when confirmed', async () => {
    const calls = mockApi({ ...baseRoutes([card()]), 'POST /finance/benefit-cards/c1/archive': { status: 200, body: {} } });
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Arquivar' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Arquivar «Refeição A»?')).toBeTruthy();
    expect(within(dialog).getByText('Deixa de aceitar movimentos; o saldo e o histórico mantêm-se.')).toBeTruthy();
    expect(find(calls, 'POST', '/finance/benefit-cards/c1/archive')).toBeUndefined();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Arquivar' }));
    await waitFor(() => expect(find(calls, 'POST', '/finance/benefit-cards/c1/archive')).toBeDefined());
  });

  it('leaves the card as it is when the archive is cancelled', async () => {
    const calls = mockApi({ ...baseRoutes([card()]), 'POST /finance/benefit-cards/c1/archive': { status: 200, body: {} } });
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Arquivar' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Voltar' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(find(calls, 'POST', '/finance/benefit-cards/c1/archive')).toBeUndefined();
  });

  it('reactivates an archived card, after confirming', async () => {
    const calls = mockApi({
      ...baseRoutes([card({ status: 'ARCHIVED' })]),
      'POST /finance/benefit-cards/c1/reactivate': { status: 200, body: {} },
    });
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reativar' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Reativar «Refeição A»?')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reativar' }));

    await waitFor(() => expect(find(calls, 'POST', '/finance/benefit-cards/c1/reactivate')).toBeDefined());
  });
});

describe('cancel a movement: a reason is required and is sent with the cancellation', () => {
  it('keeps «Anular movimento» disabled until a reason is written, then sends it', async () => {
    const calls = mockApi({
      ...baseRoutes([card()], [movement()]),
      'DELETE /finance/transactions/t1': { status: 204, body: null },
    });
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/«Carregamento de dezembro»/)).toBeTruthy();
    const confirm = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Anular movimento' });
    expect(confirm.disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText('Motivo'), { target: { value: 'Lançado por engano' } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    await waitFor(() => expect(find(calls, 'DELETE', '/finance/transactions/t1')).toBeDefined());
    expect(find(calls, 'DELETE', '/finance/transactions/t1')!.body).toEqual({ reason: 'Lançado por engano' });
  });

  it('shows a cancelled movement as cancelled, and a reversal under its own name', async () => {
    mockApi(
      baseRoutes(
        [card()],
        [
          movement({ transactionId: 't1', status: 'CANCELLED', description: 'Compra anulada' }),
          movement({ transactionId: 't2', kind: 'BENEFIT_LOAD', reversalOfId: 't9', description: 'Estorno de compra' }),
        ],
      ),
    );
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    const cancelledRow = (await screen.findByText('Compra anulada')).closest('tr')!;
    expect(cancelledRow.className).toBe('row--archived');
    expect(within(cancelledRow).getByText('Anulado')).toBeTruthy();
    expect(within(cancelledRow).queryByRole('button', { name: 'Anular' })).toBeNull();

    const reversal = screen.getByText('Estorno de compra').closest('tr')!;
    expect(within(reversal).getByText('Estorno')).toBeTruthy();
  });

  it('lists the other payments that funded a purchase, by account name', async () => {
    mockApi(
      baseRoutes(
        [card()],
        [
          movement({
            transactionId: 't3',
            kind: 'EXPENSE',
            description: 'Supermercado',
            category: 'Alimentação',
            otherPayments: [{ accountName: 'Conta Fictícia', amount: '20.000000' }],
          }),
        ],
      ),
    );
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    const row = (await screen.findByText('Supermercado')).closest('tr')!;
    expect(row.textContent).toContain(' · Alimentação');
    expect(row.textContent).toContain(' de Conta Fictícia');
  });
});

describe('rejecting a bank transfer as the source of a top-up', () => {
  it('sends the rejection for that exact transfer, and shows it as rejected', async () => {
    const calls = mockApi({
      ...baseRoutes([card()], [movement({ transactionId: 't1' })]),
      'GET /finance/benefit-cards/c1/top-up-matches': {
        body: {
          cardId: 'c1',
          currency: 'EUR',
          matches: [
            {
              topUpId: 't1',
              suggestions: [
                {
                  transactionId: 'b1',
                  kind: 'SAME_LOAD_AS_TRANSFER',
                  daysApart: 1,
                  date: '2026-12-10',
                  description: 'Transferência Fictícia',
                  decision: null,
                },
              ],
            },
          ],
        },
      },
      'POST /finance/benefit-cards/c1/top-up-links': { status: 201, body: { id: 'l2', status: 'REJECTED' } },
    });
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Rejeitar' }));

    await waitFor(() => expect(find(calls, 'POST', '/finance/benefit-cards/c1/top-up-links')).toBeDefined());
    expect(find(calls, 'POST', '/finance/benefit-cards/c1/top-up-links')!.body).toEqual({
      topUpId: 't1',
      bankTransactionId: 'b1',
      decision: 'REJECTED',
    });
  });

  it('shows a rejected suggestion as rejected, with no further rejection to make', async () => {
    mockApi({
      ...baseRoutes([card()], [movement({ transactionId: 't1' })]),
      'GET /finance/benefit-cards/c1/top-up-matches': {
        body: {
          cardId: 'c1',
          currency: 'EUR',
          matches: [
            {
              topUpId: 't1',
              suggestions: [
                {
                  transactionId: 'b1',
                  kind: 'SAME_LOAD_AS_TRANSFER',
                  daysApart: 1,
                  date: '2026-12-10',
                  description: 'Transferência Fictícia',
                  decision: 'REJECTED',
                },
              ],
            },
          ],
        },
      },
    });
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    expect(await screen.findByText('Rejeitada')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Rejeitar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Confirmar origem' })).toBeTruthy();
  });
});
