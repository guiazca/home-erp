// IMP-R03: the preview reads the database once per kind of lookup for the whole statement,
// not once per line. Synthetic data only.
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { buildPreview, type PreviewPorts } from './import-preview';

const HOUSEHOLD = 'h1';
const ACCOUNT = 'a1';
const BATCH = 'b1';

function line(n: number, amount: string, day: number, description: string) {
  return {
    id: `r${n}`,
    batchId: BATCH,
    lineNumber: n,
    rawData: {},
    parsedDate: new Date(Date.UTC(2026, 10, day)),
    parsedAmount: new Prisma.Decimal(amount),
    parsedCurrency: 'BRL',
    parsedDescription: description,
    externalId: null,
    fingerprint: null,
  };
}

function ports(stored: unknown[], postings: unknown[]) {
  const posting = { findMany: vi.fn(() => Promise.resolve(postings)) };
  const prisma = {
    importedRecord: { findMany: vi.fn(() => Promise.resolve(stored)) },
    financialAccount: { findFirst: vi.fn(() => Promise.resolve({ type: 'CHECKING', currency: 'BRL' })) },
    card: { findFirst: vi.fn(() => Promise.resolve(null)) },
    categorizationRule: { findMany: vi.fn(() => Promise.resolve([])) },
    posting,
    transaction: { findMany: vi.fn(() => Promise.resolve([])) },
  };
  return { ports: { prisma, storage: {} } as unknown as PreviewPorts, posting, prisma };
}

describe('buildPreview reads the database per kind, not per line (IMP-R03)', () => {
  const stored = [
    line(1, '-10.00', 1, 'Loja sintetica A'),
    line(2, '-22.50', 5, 'Loja sintetica B'),
    line(3, '-35.75', 9, 'Loja sintetica C'),
  ];

  it('reads postings once per kind (similar movements, card payments) whatever the number of lines', async () => {
    const { ports: p, posting } = ports(stored, []);
    await buildPreview(p, HOUSEHOLD, BATCH, ACCOUNT, []);
    // Three lines with an amount and a date: two kinds, so two queries; one per line would be six.
    expect(posting.findMany.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('matches each line only with postings of its own amount and window', async () => {
    const postings = [
      // Same amount as line 2, two days away: a probable duplicate of line 2.
      {
        transactionId: 't2',
        amount: new Prisma.Decimal('-22.50'),
        currency: 'BRL',
        transaction: { date: new Date(Date.UTC(2026, 10, 7)) },
      },
      // Same day as line 1 but another amount: must not be offered to line 1.
      {
        transactionId: 't9',
        amount: new Prisma.Decimal('-99.00'),
        currency: 'BRL',
        transaction: { date: new Date(Date.UTC(2026, 10, 1)) },
      },
      // Right amount for line 1 but ten days away: outside the window.
      {
        transactionId: 't1far',
        amount: new Prisma.Decimal('-10.00'),
        currency: 'BRL',
        transaction: { date: new Date(Date.UTC(2026, 10, 11)) },
      },
    ];
    const { ports: p } = ports(stored, postings);
    const preview = await buildPreview(p, HOUSEHOLD, BATCH, ACCOUNT, []);
    const byLine = new Map(preview.map((r) => [r.lineNumber, r]));
    expect(byLine.get(2)!.verdict).toBe('PROBABLE');
    expect(byLine.get(1)!.verdict).toBe('NEW');
    expect(byLine.get(3)!.verdict).toBe('NEW');
  });
});

describe('the preview says which lines need a declaration (declarationRequired)', () => {
  it('every record carries declarationRequired as a boolean, false for a line that is not a repeat', async () => {
    const stored = [line(1, '-10.00', 1, 'Loja sintetica A')];
    const { ports: p } = ports(stored, []);
    const [record] = await buildPreview(p, HOUSEHOLD, BATCH, ACCOUNT, []);
    expect(record!.verdict).toBe('NEW');
    expect(record!.declarationRequired).toBe(false);
  });
});

describe('a card account: the declaration of an exact repeat (WEB-06-05 follow-up)', () => {
  // The confirmation discards an exact repeat unless it is declared, for card expenses too.
  // A card expense therefore keeps the declaration; a positive card line is decided by its kind.
  // An exact repeat is a line already imported by an earlier batch of the same account.
  const earlier = (n: number, amount: string, day: number, description: string) => ({
    ...line(n, amount, day, description),
    batchId: 'outra',
  });

  it('an exact card expense needs a declaration', async () => {
    const { ports: p, prisma } = ports([earlier(1, '-50.00', 3, 'Loja sintetica D')], []);
    (prisma.card.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'c1' });
    const [record] = await buildPreview(p, HOUSEHOLD, BATCH, ACCOUNT, []);
    expect(record!.verdict).toBe('EXACT');
    expect(record!.declarationRequired).toBe(true);
  });

  it('an exact card credit is decided by its kind, not by the bank rule', async () => {
    const { ports: p, prisma } = ports([earlier(1, '120.00', 4, 'Estorno sintetico E')], []);
    (prisma.card.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'c1' });
    const [record] = await buildPreview(p, HOUSEHOLD, BATCH, ACCOUNT, []);
    expect(record!.verdict).toBe('EXACT');
    expect(record!.declarationRequired).toBe(false);
    expect(record!.cardCredit!.refundDeclarationRequired).toBe(true);
  });
});
