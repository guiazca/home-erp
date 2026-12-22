import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { connect, makeHousehold } from './helpers';

/**
 * PRF-003 (#156): compras de 120 prestações em PostgreSQL real.
 *
 * Reproduz o cenário da auditoria: uma compra longa, e duas compras concorrentes
 * no mesmo cartão (que serializam em lockCard). Mede a duração e falha se alguma
 * compra terminar em P2028 (transação fora do limite do Prisma).
 *
 * Dados sintéticos; base descartável (TEST_DATABASE_URL, sufixo _it).
 */
const { prisma, accounts, cards, transactions, ledger } = connect();

beforeAll(async () => {
  await prisma.$connect();
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function setup(label: string) {
  const H = await makeHousehold(prisma, label);
  const account = await accounts.create(H.householdId, {
    name: `Conta ${label}`,
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '0',
    openingBalanceDate: day('2026-01-01'),
  });
  const card = await cards.create(H.householdId, { name: `Cartão ${label}`, currency: 'EUR', closingDay: 20, dueDay: 28 });
  return { H, account, card };
}

function purchase(S: Awaited<ReturnType<typeof setup>>, description: string) {
  return transactions.createInstallmentPurchase(S.H.householdId, {
    cardId: S.card.id,
    categoryId: S.H.expenseCategoryId,
    totalAmount: '1200.00',
    installmentCount: 120,
    currency: 'EUR',
    purchaseDate: day('2026-11-10'),
    description,
  });
}

async function timed<T>(fn: () => Promise<T>): Promise<{ ok: true; ms: number; value: T } | { ok: false; ms: number; code: string }> {
  const start = performance.now();
  try {
    const value = await fn();
    return { ok: true, ms: Math.round(performance.now() - start), value };
  } catch (error) {
    const code = (error as { code?: string }).code ?? (error as Error).name ?? 'UNKNOWN';
    return { ok: false, ms: Math.round(performance.now() - start), code };
  }
}

describe('PRF-003 installment purchase load (#156)', () => {
  it('a 120-installment purchase completes inside the default transaction limit', async () => {
    const S = await setup('PRF003-SOLO');
    const r = await timed(() => purchase(S, 'Compra 120 prestações'));
    console.info(`[PRF-003] solo 120 installments: ${r.ms} ms, outcome=${r.ok ? 'OK' : r.code}`);

    expect(r.ok, r.ok ? '' : `failed with ${r.code} after ${r.ms} ms`).toBe(true);
  });

  it('two concurrent 120-installment purchases on the same card both complete', async () => {
    const S = await setup('PRF003-CONC');
    const results = await Promise.all([timed(() => purchase(S, 'Compra A')), timed(() => purchase(S, 'Compra B'))]);
    for (const [i, r] of results.entries()) {
      console.info(`[PRF-003] concurrent #${i + 1}: ${r.ms} ms, outcome=${r.ok ? 'OK' : r.code}`);
    }

    const failed = results.filter((r) => !r.ok);
    expect(
      failed.map((r) => (r.ok ? '' : r.code)),
      'concurrent purchases must not fail',
    ).toEqual([]);
  });
  it('a failure in the middle of a 120-installment purchase leaves nothing behind (rollback)', async () => {
    const S = await setup('PRF003-ROLLBACK');
    // A falha ocorre depois de a compra ter criado o plano e a 1.ª fatia da escrita no livro.
    const spy = vi.spyOn(ledger, 'createTransactionsBatch').mockRejectedValueOnce(new Error('falha injetada'));

    await expect(purchase(S, 'Compra com falha')).rejects.toThrow('falha injetada');
    expect(spy).toHaveBeenCalledTimes(1);

    expect(await prisma.installmentPlan.count({ where: { householdId: S.H.householdId } })).toBe(0);
    expect(await prisma.installment.count({ where: { plan: { householdId: S.H.householdId } } })).toBe(0);
    expect(await prisma.transaction.count({ where: { householdId: S.H.householdId } })).toBe(0);
  });

  it('a purchase that runs past the interactive transaction limit (P2028) is rolled back and reported as P2028', async () => {
    const S = await setup('PRF003-P2028');
    // Simula trabalho dentro da transação acima do limite padrão de 5 s do Prisma.
    const real = ledger.createTransactionsBatch.bind(ledger);
    vi.spyOn(ledger, 'createTransactionsBatch').mockImplementationOnce(async (items, tx) => {
      await new Promise((resolve) => setTimeout(resolve, 6_000));
      return real(items, tx);
    });

    const r = await timed(() => purchase(S, 'Compra lenta'));
    console.info(`[PRF-003] forced timeout: ${r.ms} ms, outcome=${r.ok ? 'OK' : r.code}`);

    expect(r.ok).toBe(false);
    expect(!r.ok && r.code).toBe('P2028');
    expect(await prisma.installmentPlan.count({ where: { householdId: S.H.householdId } })).toBe(0);
  }, 30_000);
});
