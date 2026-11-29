import { householdToday } from '../shared/household-today';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { outstandingAfterChange } from '../cards/statement-math';
import { formatIso } from '../shared/dates';
import { TransactionsService } from '../transactions/transactions.service';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { pickRate } from '../exchange-rates/rate-policy';
import { negate, toDecimal, toMoneyString } from '../shared/money';
import { newId } from '../shared/id';
import { countActiveLinks } from '../refunds/refund-guards';
import { carryImportedLines } from '../imports/imported-lines';
import { findTransferCandidates, isPairable, type PairItem } from './transfer-pairing';

const DAY_MS = 86_400_000;
/** Most recent movements of the period that candidates are searched in. */
const ANALYSIS_LIMIT = 2000;

type LoadedItem = PairItem & { isCardAccount: boolean; cardStatementId: string | null };

@Injectable()
export class TransferPairingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionsService,
    private readonly rates: ExchangeRatesService,
  ) {}

  /** Despesas/receitas ainda não canceladas que têm um único lançamento de conta. */
  private async loadItems(householdId: string, from: Date, to: Date): Promise<{ items: LoadedItem[]; truncated: boolean }> {
    const rows = await this.prisma.transaction.findMany({
      where: {
        householdId,
        kind: { in: ['EXPENSE', 'INCOME'] },
        status: { not: 'CANCELLED' },
        date: { gte: from, lte: to },
        // Benefit card movements are never half of a bank transfer.
        postings: { none: { account: { type: 'MEAL_BENEFIT' } } },
        // Something identified as a refund (or refunded) is not a transfer.
        refundsGiven: { none: { unlinkedAt: null } },
        refundsReceived: { none: { unlinkedAt: null } },
      },
      orderBy: { date: 'desc' },
      // One more than analysed, only to know whether anything was left out.
      take: ANALYSIS_LIMIT + 1,
      select: {
        id: true,
        date: true,
        description: true,
        cardStatementId: true,
        postings: {
          where: { accountId: { not: null } },
          select: { amount: true, currency: true, account: { select: { id: true, name: true, type: true } } },
        },
      },
    });
    const items = rows.slice(0, ANALYSIS_LIMIT).flatMap((t): LoadedItem[] => {
      const p = t.postings[0];
      if (t.postings.length !== 1 || !p?.account) return [];
      return [
        {
          transactionId: t.id,
          accountId: p.account.id,
          accountName: p.account.name,
          date: t.date,
          amount: toMoneyString(p.amount.toString()),
          currency: p.currency,
          description: t.description,
          isCardAccount: p.account.type === 'CREDIT_CARD',
          cardStatementId: t.cardStatementId,
        },
      ];
    });
    return { items, truncated: rows.length > ANALYSIS_LIMIT };
  }

  async candidates(householdId: string, from?: Date, to?: Date) {
    const end = to ?? (await householdToday(this.prisma, householdId));
    const start = from ?? new Date(end.getTime() - 60 * DAY_MS);
    const [{ items, truncated }, rates] = await Promise.all([
      this.loadItems(householdId, start, end),
      this.rates.forPeriod(householdId, start, end),
    ]);
    const rateFor = (a: string, b: string, date: Date) => pickRate(rates, a, b, date)?.rate ?? null;
    // Money leaving a card is never half of a pair, and a card is only paid in its own currency.
    const found = findTransferCandidates(items, rateFor).filter((c) => {
      const debit = items.find((i) => i.transactionId === c.debit.transactionId)!;
      const credit = items.find((i) => i.transactionId === c.credit.transactionId)!;
      return !debit.isCardAccount && !(credit.isCardAccount && debit.currency !== credit.currency);
    });
    const candidates = await Promise.all(
      found.map(async (c) => ({
        ...c,
        debit: { ...c.debit, date: c.debit.date.toISOString().slice(0, 10) },
        credit: { ...c.credit, date: c.credit.date.toISOString().slice(0, 10) },
        cardPayment: await this.cardPaymentOptions(householdId, items.find((i) => i.transactionId === c.credit.transactionId)!),
      })),
    );
    return {
      candidates,
      // True when older movements of the period were not analysed (IMP-020).
      truncated,
      limit: ANALYSIS_LIMIT,
      // Câmbio só é proposto com taxa de relatório registada (nunca inventada).
      crossCurrencyNote:
        'Pares entre moedas diferentes só são propostos quando existe uma taxa de relatório registada (ecrã Câmbio); a taxa efetiva fica a implícita no par.',
    };
  }

  /**
   * When the money arrives on a card, the pair is a statement payment (decision
   * C6-A). Lists the statements that would still owe once the credit being
   * replaced is gone; the oldest is only the suggestion.
   */
  private async cardPaymentOptions(householdId: string, credit: LoadedItem) {
    if (!credit.isCardAccount) return null;
    const card = await this.prisma.card.findFirst({
      where: { householdId, accountId: credit.accountId },
      select: { id: true, name: true },
    });
    if (!card) return null;
    const statements = await this.prisma.cardStatement.findMany({ where: { cardId: card.id }, orderBy: { closingDate: 'asc' } });
    const owing = outstandingAfterChange(statements, credit.cardStatementId, new Prisma.Decimal(credit.amount)).filter(
      (s) => s.outstandingAfter.greaterThan(0),
    );
    return {
      cardId: card.id,
      cardName: card.name,
      statements: owing.map((s) => ({
        id: s.id,
        closingDate: formatIso(s.closingDate),
        dueDate: formatIso(s.dueDate),
        outstanding: toMoneyString(s.outstandingAfter.toString()),
      })),
      suggestedStatementId: owing[0]?.id ?? null,
    };
  }

  /**
   * Confirma um par: cria UMA transferência e cancela as duas transações
   * originais (com revisão e auditoria; nada é apagado). Tudo numa só transação
   * de base de dados.
   */
  async pair(householdId: string, debitId: string, creditId: string, actorId?: string, statementId?: string, allowExcess?: boolean) {
    if (debitId === creditId) throw new BadRequestException('Escolha duas transações diferentes.');
    const rows = await this.prisma.transaction.findMany({
      where: { id: { in: [debitId, creditId] }, householdId },
      include: { postings: true, reversals: { where: { status: { not: 'CANCELLED' } }, select: { id: true } } },
    });
    const debit = rows.find((r) => r.id === debitId);
    const credit = rows.find((r) => r.id === creditId);
    if (!debit || !credit) throw new NotFoundException('Transação não encontrada.');

    const toItem = async (t: (typeof rows)[number]): Promise<PairItem & { isCardAccount: boolean }> => {
      if (t.status === 'CANCELLED' || (t.kind !== 'EXPENSE' && t.kind !== 'INCOME')) {
        throw new BadRequestException('Só despesas e receitas ativas podem ser emparelhadas.');
      }
      // A refund and a refunded purchase belong together: pairing would cancel one side of the link.
      if (t.reversalOfId || (t.reversals?.length ?? 0) > 0) {
        throw new BadRequestException('Estornos e compras estornadas não podem ser emparelhados.');
      }
      const accountPostings = t.postings.filter((p) => p.accountId !== null);
      if (accountPostings.length !== 1) throw new BadRequestException('Transação com lançamentos inesperados.');
      const p = accountPostings[0]!;
      const account = await this.prisma.financialAccount.findFirst({
        where: { id: p.accountId!, householdId },
        select: { id: true, name: true, type: true },
      });
      if (!account) throw new NotFoundException('Conta não encontrada.');
      if (account.type === 'MEAL_BENEFIT') {
        throw new BadRequestException('Movimentos de um cartão de benefício não podem ser emparelhados.');
      }
      return {
        transactionId: t.id,
        accountId: account.id,
        accountName: account.name,
        date: t.date,
        amount: toMoneyString(p.amount.toString()),
        currency: p.currency,
        description: t.description,
        isCardAccount: account.type === 'CREDIT_CARD',
      };
    };
    const d = await toItem(debit);
    const c = await toItem(credit);

    // Em câmbio o humano confirma o par; a taxa de relatório não é exigida
    // aqui (só para propor), mas as restantes regras mantêm-se.
    const cross = d.currency !== c.currency;
    const pairable = cross
      ? toDecimal(d.amount).isNegative() &&
        toDecimal(c.amount).isPositive() &&
        d.accountId !== c.accountId &&
        Math.abs(d.date.getTime() - c.date.getTime()) <= 5 * DAY_MS
      : isPairable(d, c);
    if (!pairable) {
      throw new BadRequestException(
        'Estas transações não cumprem as regras de emparelhamento (contas diferentes, sinais opostos, mesmo montante na mesma moeda, datas próximas).',
      );
    }

    if (d.isCardAccount) {
      throw new BadRequestException('Dinheiro que sai de um cartão não pode ser emparelhado como transferência.');
    }
    const card = c.isCardAccount
      ? await this.prisma.card.findFirst({ where: { householdId, accountId: c.accountId }, select: { id: true } })
      : null;
    if (c.isCardAccount) {
      if (!card) throw new BadRequestException('Esta conta de cartão não tem um cartão com faturas.');
      if (cross) throw new BadRequestException('O pagamento de um cartão tem de ser na moeda do cartão.');
      if (!statementId && !allowExcess) throw new BadRequestException('Escolha a fatura que este pagamento liquida.');
    } else if (statementId || allowExcess) {
      throw new BadRequestException('Só o emparelhamento com um cartão tem fatura.');
    }

    const amount = negate(d.amount).toString();
    const reason = `Emparelhadas como transferência (${debitId} / ${creditId})`;
    const transferId = await this.prisma.$transaction(async (tx) => {
      // Lock both originals (in id order, so two pairings cannot deadlock) and
      // re-check them: the checks above ran before the transaction.
      for (const id of [debitId, creditId].sort()) {
        await tx.$queryRaw`SELECT id FROM transactions WHERE id = ${id}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
      }
      const stillFree = await tx.transaction.count({
        where: {
          id: { in: [debitId, creditId] },
          householdId,
          status: { not: 'CANCELLED' },
          reversals: { none: { status: { not: 'CANCELLED' } } },
        },
      });
      if (stillFree !== 2) throw new ConflictException('As transações foram alteradas entretanto. Atualize e tente de novo.');
      // Pairing cancels both originals, which would silently undo a refund link.
      if ((await countActiveLinks(tx, householdId, [debitId, creditId])) > 0) {
        throw new BadRequestException('Uma destas transações está ligada a um reembolso. Desfaça primeiro a ligação.');
      }
      // The originals go first: a card credit being replaced no longer lowers
      // its statement when the payment checks what is owed.
      await this.transactions.cancelInTx(tx, householdId, debit, reason, actorId);
      await this.transactions.cancelInTx(tx, householdId, credit, reason, actorId);
      const created = card
        ? await this.transactions.payCardStatementInTx(
            tx,
            householdId,
            { cardId: card.id, fromAccountId: d.accountId, amount: toMoneyString(amount), date: d.date, statementId, notes: reason, allowExcess },
            actorId,
          )
        : await this.transactions.createTransferInTx(
          tx,
          householdId,
          {
            fromAccountId: d.accountId,
            toAccountId: c.accountId,
            amount: toMoneyString(amount),
            currency: d.currency,
            ...(cross
              ? {
                  receivedAmount: c.amount,
                  receivedCurrency: c.currency,
                  // Taxa efetiva implícita (já inclui eventuais comissões).
                  exchangeRate: toDecimal(c.amount).div(toDecimal(amount)).toFixed(12),
                }
              : {}),
            date: d.date,
            description: `Transferência: ${d.description}`,
            notes: reason,
          },
          actorId,
          cross,
        );
      // Both statements keep standing for the movement they became (D16).
      await carryImportedLines(tx, householdId, [debitId, creditId], created.id);
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId,
          actorType: 'HUMAN',
          actorId,
          action: 'transfer.paired',
          entityType: 'Transaction',
          entityId: created.id,
          reason,
          changedFields: ['kind'],
        },
      });
      return created.id;
    });
    return { transferId };
  }
}
