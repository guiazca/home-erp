import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type TransactionKind, type TransactionStatus, type Provenance } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { keyWithDigest } from './request-digest';
import { newId } from '../../../shared/id';
import { add, moneyDigits, toDecimal, toMoneyString } from '../../../shared/money';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditStamp } from '../../../platform/audit/audit-event';

/**
 * O primitivo contabilístico.
 *
 * TODA a escrita no livro passa por aqui. É o único sítio onde uma Posting é
 * criada, e é aqui que os invariantes são verificados antes de chegarem à base
 * de dados:
 *
 *   - a soma das linhas é zero, por moeda;
 *   - cada linha toca exatamente uma conta ou uma categoria;
 *   - contas e categorias pertencem ao household do pedido (invariante I1).
 *
 * The database enforces all but the household membership, which exists only here:
 * one target per line, a non-zero amount, upper-case currency codes (migration
 * 20260808161500), and the zero sum with booked lines kept as written (ADR-0057).
 * The checks stay in the application so the error is useful; the database refuses
 * even if a new path forgets to validate.
 */

export interface PostingInput {
  accountId?: string;
  categoryId?: string;
  /** String decimal. `number` nunca entra num caminho de cálculo. ADR-0013. */
  amount: string;
  currency: string;
  baseAmount?: string;
  baseCurrency?: string;
  exchangeRateId?: string;
  memo?: string;
}

export interface CreateTransactionInput {
  householdId: string;
  kind: TransactionKind;
  description: string;
  date: Date;
  postings: PostingInput[];
  status?: TransactionStatus;
  provenance?: Provenance;
  notes?: string;
  merchantId?: string;
  tags?: string[];
  cardStatementId?: string;
  installmentId?: string;
  expectedChargeId?: string;
  importedRecordId?: string;
  billId?: string;
  idempotencyKey?: string;
  /** Digest of the request the key came with (FIN-009); kept on the creation audit event. */
  requestDigest?: string;
  reversalOfId?: string;
  /** Last civil day a benefit load is valid (issue #287). Null when not registered. */
  benefitValidUntil?: Date;
  /** Card purchases in another currency: original amount and currency, informational only. */
  originalAmount?: string;
  originalCurrency?: string;
  actorId?: string;
}

@Injectable()
export class LedgerService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Cria uma transação com as suas linhas, numa única transação de base de
   * dados. Ou existe o evento completo, ou não existe nada.
   */
  async createTransaction(input: CreateTransactionInput, tx?: Prisma.TransactionClient): Promise<string> {
    this.assertBalanced(input.postings);

    const run = async (client: Prisma.TransactionClient): Promise<string> => {
      await this.assertOwnership(client, input.householdId, input.postings);
      await this.assertAccountsOpen(client, input);

      const transactionId = newId();

      await client.transaction.create({
        data: {
          id: transactionId,
          householdId: input.householdId,
          kind: input.kind,
          status: input.status ?? 'CLEARED',
          description: input.description,
          notes: input.notes,
          date: input.date,
          merchantId: input.merchantId,
          tags: input.tags ?? [],
          provenance: input.provenance ?? 'MANUAL',
          cardStatementId: input.cardStatementId,
          installmentId: input.installmentId,
          expectedChargeId: input.expectedChargeId,
          importedRecordId: input.importedRecordId,
          billId: input.billId,
          idempotencyKey: input.idempotencyKey,
          reversalOfId: input.reversalOfId,
          benefitValidUntil: input.benefitValidUntil,
          originalAmount: input.originalAmount,
          originalCurrency: input.originalCurrency?.toUpperCase(),
          postings: {
            create: input.postings.map((p) => ({
              id: newId(),
              accountId: p.accountId,
              categoryId: p.categoryId,
              amount: new Prisma.Decimal(toDecimal(p.amount).toString()),
              currency: p.currency.toUpperCase(),
              baseAmount: p.baseAmount !== undefined ? new Prisma.Decimal(toDecimal(p.baseAmount).toString()) : undefined,
              baseCurrency: p.baseCurrency?.toUpperCase(),
              exchangeRateId: p.exchangeRateId,
              memo: p.memo,
            })),
          },
        },
      });

      // Auditoria escrita na MESMA transação do facto de negócio.
      await client.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId: input.householdId,
          actorType: actorTypeOf(input.actorId),
          actorId: input.actorId,
          action: `transaction.created.${input.kind.toLowerCase()}`,
          entityType: 'Transaction',
          entityId: transactionId,
          idempotencyKey: keyWithDigest(input.idempotencyKey, input.requestDigest),
        },
      });

      return transactionId;
    };

    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  /**
   * Como `createTransaction`, para várias transações de uma vez, dentro de uma
   * transação que o chamador já abriu (uma compra em prestações). Cada uma passa
   * pelas mesmas verificações. Os ownership e as contas abertas são verificados
   * uma vez para o conjunto, e as escritas são em lote: é isto que mantém o
   * trabalho dentro do limite de tempo da transação (PRF-003, #156).
   */
  async createTransactionsBatch(inputs: CreateTransactionInput[], tx: Prisma.TransactionClient): Promise<string[]> {
    if (inputs.length === 0) return [];
    const [first] = inputs as [CreateTransactionInput];
    for (const input of inputs) {
      if (input.householdId !== first.householdId || input.kind !== first.kind) {
        throw new BadRequestException({ messageCode: 'LEDGER_BATCH_MIXED' });
      }
      this.assertBalanced(input.postings);
    }

    const allPostings = inputs.flatMap((input) => input.postings);
    await this.assertOwnership(tx, first.householdId, allPostings);
    await this.assertAccountsOpen(tx, { ...first, postings: allPostings });

    const ids = inputs.map(() => newId());
    await tx.transaction.createMany({
      data: inputs.map((input, i) => ({
        id: ids[i]!,
        householdId: input.householdId,
        kind: input.kind,
        status: input.status ?? 'CLEARED',
        description: input.description,
        notes: input.notes,
        date: input.date,
        merchantId: input.merchantId,
        tags: input.tags ?? [],
        provenance: input.provenance ?? 'MANUAL',
        cardStatementId: input.cardStatementId,
        installmentId: input.installmentId,
        expectedChargeId: input.expectedChargeId,
        importedRecordId: input.importedRecordId,
        billId: input.billId,
        idempotencyKey: input.idempotencyKey,
        reversalOfId: input.reversalOfId,
        benefitValidUntil: input.benefitValidUntil,
        // Same fields as the single path (FIN-27): the original amount is not lost in batches.
        originalAmount: input.originalAmount,
        originalCurrency: input.originalCurrency?.toUpperCase(),
      })),
    });

    await tx.posting.createMany({
      data: inputs.flatMap((input, i) =>
        input.postings.map((p) => ({
          id: newId(),
          transactionId: ids[i]!,
          accountId: p.accountId,
          categoryId: p.categoryId,
          amount: new Prisma.Decimal(toDecimal(p.amount).toString()),
          currency: p.currency.toUpperCase(),
          baseAmount: p.baseAmount !== undefined ? new Prisma.Decimal(toDecimal(p.baseAmount).toString()) : undefined,
          baseCurrency: p.baseCurrency?.toUpperCase(),
          exchangeRateId: p.exchangeRateId,
          memo: p.memo,
        })),
      ),
    });

    // Auditoria na mesma transação, uma por transação, como no caminho unitário.
    await tx.auditEvent.createMany({
      data: inputs.map((input, i) => ({
        ...auditStamp(),
        householdId: input.householdId,
        actorType: actorTypeOf(input.actorId),
        actorId: input.actorId,
        action: `transaction.created.${input.kind.toLowerCase()}`,
        entityType: 'Transaction',
        entityId: ids[i]!,
        idempotencyKey: keyWithDigest(input.idempotencyKey, input.requestDigest),
      })),
    });

    return ids;
  }

  /**
   * A soma das linhas tem de ser zero — por moeda.
   *
   * Uma transferência internacional tem duas moedas, e cada uma fecha contra a
   * sua contrapartida. Somar EUR com BRL não teria significado.
   */
  private assertBalanced(postings: PostingInput[]): void {
    if (postings.length < 2) {
      throw new BadRequestException({ messageCode: 'LEDGER_LINES_MIN' });
    }

    const byCurrency = new Map<string, string[]>();
    for (const posting of postings) {
      const hasAccount = Boolean(posting.accountId);
      const hasCategory = Boolean(posting.categoryId);
      if (hasAccount === hasCategory) {
        throw new BadRequestException({ messageCode: 'LEDGER_LINE_TARGET_EXCLUSIVE' });
      }
      if (toDecimal(posting.amount).isZero()) {
        throw new BadRequestException({ messageCode: 'LEDGER_LINE_ZERO_AMOUNT' });
      }

      const currency = posting.currency.toUpperCase();
      const list = byCurrency.get(currency) ?? [];
      // As the column will store it (6 decimals): what balances only before rounding is refused here.
      list.push(toDecimal(posting.amount).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP).toFixed());
      byCurrency.set(currency, list);
    }

    for (const [currency, amounts] of byCurrency) {
      const total = add(...amounts);
      if (!total.isZero()) {
        throw new BadRequestException({
          messageCode: 'LEDGER_CURRENCY_NOT_BALANCED',
          messageParams: { currency, difference: moneyDigits(total, currency) },
        });
      }
    }
  }

  /**
   * Contas arquivadas (ou encerradas) não recebem novos movimentos. O histórico
   * mantém-se e continua consultável; só a escrita é recusada.
   *
   * Exceção: o pagamento de um cartão arquivado pode liquidar a sua dívida na
   * conta do próprio cartão — arquivar não pode impedir que se pague o que se deve.
   * A conta de onde sai o dinheiro continua a ter de estar ativa.
   */
  private async assertAccountsOpen(client: Prisma.TransactionClient, input: CreateTransactionInput): Promise<void> {
    const accountIds = [...new Set(input.postings.map((p) => p.accountId).filter(Boolean))] as string[];
    if (accountIds.length === 0) return;

    // FOR SHARE: impede que a conta seja arquivada (UPDATE) enquanto este
    // movimento está em curso, e vice-versa. Sem o bloqueio, um arquivo
    // concluído entre esta leitura e o INSERT deixaria um movimento numa conta
    // já arquivada. O arquivo espera pelo commit; um movimento posterior lê
    // o estado novo e é recusado.
    const accounts = await client.$queryRaw<Array<{ id: string; name: string; status: string; type: string }>>`
      SELECT id, name, status::text AS status, type::text AS type
      FROM finance.financial_accounts
      WHERE id = ANY(${accountIds}::uuid[]) AND "householdId" = ${input.householdId}::uuid
      FOR SHARE`;

    this.assertBenefitRules(input, new Set(accounts.filter((a) => a.type === 'MEAL_BENEFIT').map((a) => a.id)));

    for (const account of accounts) {
      if (account.status === 'ACTIVE') continue;
      if (input.kind === 'CARD_PAYMENT' && account.type === 'CREDIT_CARD') continue;
      throw new BadRequestException({
        messageCode: account.status === 'ARCHIVED' ? 'LEDGER_ACCOUNT_ARCHIVED' : 'LEDGER_ACCOUNT_CLOSED',
        messageParams: { name: account.name },
      });
    }
  }

  /**
   * What may move a meal benefit card (ADR-0017). Enforced here, the single
   * write path, so no endpoint can turn restricted value into free money.
   */
  private assertBenefitRules(input: CreateTransactionInput, benefitIds: Set<string>): void {
    const accountLines = input.postings.filter((p) => p.accountId);
    const benefitLines = accountLines.filter((p) => benefitIds.has(p.accountId!));

    if (input.kind === 'BENEFIT_LOAD') {
      if (benefitLines.length === 0 || benefitLines.length !== accountLines.length) {
        throw new BadRequestException({ messageCode: 'LEDGER_TOP_UP_NOT_BENEFIT_CARD' });
      }
      if (benefitLines.some((p) => toDecimal(p.amount).isNegative())) {
        throw new BadRequestException({ messageCode: 'LEDGER_TOP_UP_DIRECTION' });
      }
      return;
    }
    if (benefitLines.length === 0) return;

    if (input.kind === 'EXPENSE' || input.kind === 'ADJUSTMENT') return;
    if (input.kind === 'TRANSFER') {
      // A self-funded top-up is a transfer in one currency (ADR-0017 §6).
      if (new Set(input.postings.map((p) => p.currency.toUpperCase())).size > 1) {
        throw new BadRequestException({ messageCode: 'LEDGER_TOP_UP_CURRENCY' });
      }
      // Self-funded top-up only: money goes in, never out.
      if (benefitLines.some((p) => toDecimal(p.amount).isNegative())) {
        throw new BadRequestException({ messageCode: 'LEDGER_BENEFIT_TRANSFER_OUT' });
      }
      return;
    }
    throw new BadRequestException({
      messageCode: input.kind === 'INCOME' ? 'LEDGER_BENEFIT_INCOME' : 'LEDGER_BENEFIT_KIND_NOT_ALLOWED',
    });
  }

  /**
   * Confirma que todas as contas e categorias referidas pertencem ao household.
   *
   * Sem isto, bastaria conhecer o id de uma conta de outra família para lhe
   * escrever movimentos. A posse de um identificador nunca é autorização.
   */
  private async assertOwnership(client: Prisma.TransactionClient, householdId: string, postings: PostingInput[]): Promise<void> {
    const accountIds = [...new Set(postings.map((p) => p.accountId).filter(Boolean))] as string[];
    const categoryIds = [...new Set(postings.map((p) => p.categoryId).filter(Boolean))] as string[];

    if (accountIds.length > 0) {
      const count = await client.financialAccount.count({
        where: { id: { in: accountIds }, householdId },
      });
      if (count !== accountIds.length) {
        throw new NotFoundException({ messageCode: 'LEDGER_ACCOUNT_NOT_FOUND' });
      }
    }

    if (categoryIds.length > 0) {
      const count = await client.category.count({
        where: { id: { in: categoryIds }, householdId },
      });
      if (count !== categoryIds.length) {
        throw new NotFoundException({ messageCode: 'LEDGER_CATEGORY_NOT_FOUND' });
      }
    }
  }

  /** Saldo de uma conta: saldo inicial mais a soma dos movimentos não cancelados. */
  async accountBalance(householdId: string, accountId: string): Promise<string> {
    const account = await this.prisma.financialAccount.findFirst({
      where: { id: accountId, householdId },
      select: { openingBalance: true, currency: true },
    });
    if (!account) throw new NotFoundException({ messageCode: 'LEDGER_ACCOUNT_NOT_FOUND' });

    // Only postings in the account's own currency (see AccountsService).
    const sum = await this.prisma.posting.aggregate({
      where: { accountId, currency: account.currency, transaction: { status: { not: 'CANCELLED' } } },
      _sum: { amount: true },
    });

    return toMoneyString(add(account.openingBalance.toString(), (sum._sum.amount ?? new Prisma.Decimal(0)).toString()));
  }
}
