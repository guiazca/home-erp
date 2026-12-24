import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { TransactionsService } from './transactions.service';
import { CardsService } from '../cards/cards.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { LedgerService } from '../ledger/ledger.service';
import { formatIso, parseIso } from '../../../shared/dates';
import type { RefundsService } from '../refunds/refunds.service';

/**
 * 0.2.0: a 1.ª parcela entra na fatura do ciclo da compra (não na seguinte) e a
 * soma das parcelas é exata ao cêntimo.
 *
 * Dados sintéticos: cartões e households fictícios.
 */
const OWNER = 'household-a';

function build(closingDay = 20, dueDay = 28, cardHousehold = OWNER, cardCurrency = 'EUR') {
  const statements = new Map<string, { id: string }>();
  const created: Array<{ date: Date; statementClosing: string; amount: string; description: string }> = [];
  const plans: Array<Record<string, unknown>> = [];
  const installments: Array<Array<{ sequence: number; amount: Prisma.Decimal; dueDate: Date }>> = [];
  const cardLookups: Array<unknown> = [];
  const tx = {
    card: {
      // Scoped by household, as the service must do: another household's card is not found.
      findFirst: vi.fn((args: { where: { id: string; householdId: string } }) => {
        cardLookups.push(args.where);
        if (args.where.householdId !== cardHousehold) return Promise.resolve(null);
        return Promise.resolve({ accountId: 'cacc', closingDay, dueDay, currency: cardCurrency });
      }),
    },
    category: { findFirst: vi.fn(() => Promise.resolve({ type: 'EXPENSE' })) },
    installmentPlan: {
      create: vi.fn((args: { data: Record<string, unknown> }) => {
        plans.push(args.data);
        return Promise.resolve({});
      }),
    },
    installment: {
      createMany: vi.fn((args: { data: Array<{ sequence: number; amount: Prisma.Decimal; dueDate: Date }> }) => {
        installments.push(args.data);
        return Promise.resolve({ count: args.data.length });
      }),
    },
    auditEvent: { create: vi.fn(() => Promise.resolve({})) },
  };
  const prisma = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } as unknown as PrismaService;
  const cards = new CardsService(prisma);
  // One recalculation per plan (PRF-003): the purchase no longer recalculates per installment.
  vi.spyOn(cards, 'recalculateCard').mockResolvedValue();
  vi.spyOn(cards, 'lockCard').mockResolvedValue();
  // Batched statement resolution (PRF-003): one statement per closing date, created on demand.
  vi.spyOn(cards, 'resolveStatementsForCycles').mockImplementation((_cardId, cycles) =>
    Promise.resolve(
      cycles.map((c) => {
        const key = formatIso(c.closingDate);
        if (!statements.has(key)) statements.set(key, { id: `st-${key}` });
        return statements.get(key)!.id;
      }),
    ),
  );
  const ledger = {
    createTransactionsBatch: vi.fn(
      (inputs: Array<{ date: Date; cardStatementId: string; description: string; postings: Array<{ amount: string }> }>) => {
        for (const input of inputs) {
          const closing = [...statements.entries()].find(([, v]) => v.id === input.cardStatementId)![0];
          created.push({ date: input.date, statementClosing: closing, amount: input.postings[1]!.amount, description: input.description });
        }
        return Promise.resolve(inputs.map((_, i) => `t${i}`));
      },
    ),
  } as unknown as LedgerService;
  const service = new TransactionsService(prisma, ledger, cards, {} as RefundsService);
  return { service, created, plans, installments, cardLookups, tx };
}

const base = { cardId: 'c', categoryId: 'k', currency: 'EUR', description: 'Portátil' };

describe('createInstallmentPurchase — ciclo da fatura', () => {
  it('compra a 10/11 com fecho a 20/11: 1.ª parcela na fatura que fecha em novembro', async () => {
    const { service, created } = build();
    await service.createInstallmentPurchase(OWNER, {
      ...base,
      totalAmount: '300.00',
      installmentCount: 3,
      purchaseDate: parseIso('2026-11-10'),
    });
    expect(created.map((c) => c.statementClosing)).toEqual(['2026-11-20', '2026-12-20', '2027-01-20']);
  });

  it('compra a 25/11 com fecho a 20/11: 1.ª parcela na fatura de dezembro', async () => {
    const { service, created } = build();
    await service.createInstallmentPurchase(OWNER, {
      ...base,
      totalAmount: '300.00',
      installmentCount: 2,
      purchaseDate: parseIso('2026-11-25'),
    });
    expect(created.map((c) => c.statementClosing)).toEqual(['2026-12-20', '2027-01-20']);
  });

  it('compra no dia do fecho entra na fatura que fecha nesse dia', async () => {
    const { service, created } = build();
    await service.createInstallmentPurchase(OWNER, {
      ...base,
      totalAmount: '100.00',
      installmentCount: 1,
      purchaseDate: parseIso('2026-11-20'),
    });
    expect(created[0]!.statementClosing).toBe('2026-11-20');
  });

  it('a soma das parcelas é exata (100,00 / 3)', async () => {
    const { service, created } = build();
    await service.createInstallmentPurchase(OWNER, {
      ...base,
      totalAmount: '100.00',
      installmentCount: 3,
      purchaseDate: parseIso('2026-11-10'),
    });
    const sum = created.reduce((a, c) => a.plus(c.amount), new Prisma.Decimal(0));
    expect(sum.toFixed(2)).toBe('100.00');
    expect(created.map((c) => new Prisma.Decimal(c.amount).toFixed(2)).sort()).toEqual(['33.33', '33.33', '33.34']);
  });

  it('permite ajustar explicitamente a fatura da 1.ª parcela', async () => {
    const { service, created } = build();
    await service.createInstallmentPurchase(OWNER, {
      ...base,
      totalAmount: '200.00',
      installmentCount: 2,
      purchaseDate: parseIso('2026-11-10'),
      firstStatementMonth: '2026-12',
    });
    expect(created.map((c) => c.statementClosing)).toEqual(['2026-12-20', '2027-01-20']);
  });
});

describe('createInstallmentPurchase — plano, sequência N/M e vencimentos', () => {
  it('descreve cada parcela com a sequência N/M e a data de vencimento da fatura', async () => {
    const { service, created } = build();
    await service.createInstallmentPurchase(OWNER, {
      ...base,
      totalAmount: '300.00',
      installmentCount: 3,
      purchaseDate: parseIso('2026-11-10'),
    });
    expect(created.map((c) => c.description)).toEqual(['Portátil (1/3)', 'Portátil (2/3)', 'Portátil (3/3)']);
    expect(created.map((c) => formatIso(c.date))).toEqual(['2026-11-28', '2026-12-28', '2027-01-28']);
  });

  it('o plano guarda o primeiro vencimento e o total, e as prestações ficam numeradas de 1 a N', async () => {
    const { service, plans, installments } = build();
    await service.createInstallmentPurchase(OWNER, {
      ...base,
      totalAmount: '100.00',
      installmentCount: 3,
      purchaseDate: parseIso('2026-11-10'),
    });
    expect(plans[0]).toMatchObject({ installmentCount: 3, currency: 'EUR' });
    expect(formatIso(plans[0]!.firstDueDate as Date)).toBe('2026-11-28');
    expect(installments[0]!.map((i) => i.sequence)).toEqual([1, 2, 3]);
    expect(installments[0]!.map((i) => i.amount.toFixed(2))).toEqual(['33.33', '33.33', '33.34']);
  });

  it('com financiamento, as prestações somam o financiado e o plano guarda os dois valores', async () => {
    const { service, plans, installments } = build();
    await service.createInstallmentPurchase(OWNER, {
      ...base,
      totalAmount: '1000.00',
      financedAmount: '1020.00',
      installmentCount: 12,
      purchaseDate: parseIso('2026-11-10'),
    });
    const sum = installments[0]!.reduce((a, i) => a.plus(i.amount), new Prisma.Decimal(0));
    expect(sum.toFixed(2)).toBe('1020.00');
    expect(plans[0]).toMatchObject({ principalAmount: expect.anything(), financedAmount: expect.anything() });
    expect(new Prisma.Decimal(plans[0]!.principalAmount as string).toFixed(2)).toBe('1000.00');
    expect(new Prisma.Decimal(plans[0]!.financedAmount as string).toFixed(2)).toBe('1020.00');
  });

  it('mudança de ano: o vencimento passa de dezembro para janeiro sem saltar prestações', async () => {
    const { service, installments } = build();
    await service.createInstallmentPurchase(OWNER, {
      ...base,
      totalAmount: '120.00',
      installmentCount: 4,
      purchaseDate: parseIso('2026-12-05'),
    });
    expect(installments[0]!.map((i) => formatIso(i.dueDate))).toEqual(['2026-12-28', '2027-01-28', '2027-02-28', '2027-03-28']);
  });
});

describe('createInstallmentPurchase — validação (recusa antes de gravar)', () => {
  it('rejeita contagens fora de 1..120', async () => {
    const { service, tx } = build();
    const args = { ...base, totalAmount: '100.00', purchaseDate: parseIso('2026-11-10') };
    await expect(service.createInstallmentPurchase(OWNER, { ...args, installmentCount: 0 })).rejects.toMatchObject({
      response: { messageCode: 'TRANSACTION_INSTALMENTS_RANGE' },
    });
    await expect(service.createInstallmentPurchase(OWNER, { ...args, installmentCount: 121 })).rejects.toMatchObject({
      response: { messageCode: 'TRANSACTION_INSTALMENTS_RANGE' },
    });
    expect(tx.installmentPlan.create).not.toHaveBeenCalled();
  });

  it('rejeita montantes com mais casas decimais do que o EUR (3 casas)', async () => {
    const { service, tx } = build();
    await expect(
      service.createInstallmentPurchase(OWNER, {
        ...base,
        totalAmount: '100.005',
        installmentCount: 2,
        purchaseDate: parseIso('2026-11-10'),
      }),
    ).rejects.toMatchObject({ response: { messageCode: 'MONEY_MAX_DECIMALS' } });
    expect(tx.installmentPlan.create).not.toHaveBeenCalled();
  });

  it('rejeita total zero ou negativo', async () => {
    const { service } = build();
    for (const totalAmount of ['0.00', '-10.00']) {
      await expect(
        service.createInstallmentPurchase(OWNER, { ...base, totalAmount, installmentCount: 2, purchaseDate: parseIso('2026-11-10') }),
      ).rejects.toMatchObject({ response: { messageCode: 'TRANSACTION_TOTAL_NOT_POSITIVE' } });
    }
  });

  it('rejeita um financiado inferior ao valor da compra (o custo do financiamento nunca é negativo)', async () => {
    const { service } = build();
    await expect(
      service.createInstallmentPurchase(OWNER, {
        ...base,
        totalAmount: '100.00',
        financedAmount: '90.00',
        installmentCount: 2,
        purchaseDate: parseIso('2026-11-10'),
      }),
    ).rejects.toMatchObject({ response: { messageCode: 'TRANSACTION_FINANCED_BELOW_PURCHASE' } });
  });

  it('rejeita mais prestações do que cêntimos (cada prestação tem de ser ≥ 0,01)', async () => {
    const { service, tx } = build();
    await expect(
      service.createInstallmentPurchase(OWNER, { ...base, totalAmount: '0.02', installmentCount: 3, purchaseDate: parseIso('2026-11-10') }),
    ).rejects.toMatchObject({ response: { messageCode: 'TRANSACTION_INSTALMENTS_TOO_MANY' } });
    expect(tx.installmentPlan.create).not.toHaveBeenCalled();
  });

  it('rejeita uma moeda da compra diferente da moeda do cartão', async () => {
    const { service, tx } = build(20, 28, OWNER, 'EUR');
    await expect(
      service.createInstallmentPurchase(OWNER, {
        ...base,
        currency: 'BRL',
        totalAmount: '100.00',
        installmentCount: 2,
        purchaseDate: parseIso('2026-11-10'),
      }),
    ).rejects.toMatchObject({ response: { messageCode: 'TRANSACTION_PURCHASE_CURRENCY_NOT_CARD_CURRENCY' } });
    expect(tx.installmentPlan.create).not.toHaveBeenCalled();
  });

  it('rejeita uma fatura da 1.ª parcela anterior ao mês da compra', async () => {
    const { service } = build();
    await expect(
      service.createInstallmentPurchase(OWNER, {
        ...base,
        totalAmount: '100.00',
        installmentCount: 2,
        purchaseDate: parseIso('2026-11-10'),
        firstStatementMonth: '2026-10',
      }),
    ).rejects.toMatchObject({ response: { messageCode: 'TRANSACTION_FIRST_INSTALMENT_BILL_TOO_EARLY' } });
  });
});

describe('createInstallmentPurchase — isolamento entre households', () => {
  it('o cartão é procurado com o householdId de quem compra', async () => {
    const { service, cardLookups } = build();
    await service.createInstallmentPurchase(OWNER, {
      ...base,
      totalAmount: '100.00',
      installmentCount: 2,
      purchaseDate: parseIso('2026-11-10'),
    });
    expect(cardLookups).toEqual([{ id: 'c', householdId: OWNER }]);
  });

  it('um cartão de outro household não é usado: NotFound e nada gravado', async () => {
    const { service, tx, created } = build(20, 28, 'household-b');
    await expect(
      service.createInstallmentPurchase(OWNER, {
        ...base,
        totalAmount: '100.00',
        installmentCount: 2,
        purchaseDate: parseIso('2026-11-10'),
      }),
    ).rejects.toMatchObject({ response: { messageCode: 'TRANSACTION_CARD_NOT_FOUND' } });
    expect(tx.installmentPlan.create).not.toHaveBeenCalled();
    expect(tx.installment.createMany).not.toHaveBeenCalled();
    expect(created).toHaveLength(0);
  });
});
