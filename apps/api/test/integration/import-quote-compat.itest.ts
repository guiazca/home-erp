/**
 * Statements imported before the strict reader are still recognised (R2.6
 * review). That reader DELETED a quote inside an unquoted field; this one keeps
 * it. Each case first stores a line exactly as the old reader did (description
 * without the quotes and the fingerprint of that text), then loads the real file.
 * Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';
import { fingerprint } from '../../src/modules/finance/imports/csv-parser';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, cards, transactions } = connect();
const storage = {
  put: () => Promise.resolve(),
  get: () => Promise.resolve(Buffer.from('')),
  delete: () => Promise.resolve(),
  exists: () => Promise.resolve(true),
  checksum: () => Promise.resolve('x'),
};
const imports = new ImportsService(prisma, ledger, storage as never, cards, transactions);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const GENERIC = { date: 'date', description: 'description', amount: 'amount' };
const MILLENNIUM = {
  date: 'Data lançamento',
  description: 'Descrição',
  amount: 'Montante',
  dateFormat: 'DMY' as const,
  decimalSeparator: '.' as const,
};
const withId = (id: string) => ({ ...GENERIC, externalId: id });

const CASES = [
  {
    name: 'generic, a quoted word',
    currency: 'EUR',
    mapping: GENERIC,
    file: 'date,description,amount\n2026-11-03,Cafe "Central" Lisboa,-2.50\n',
    stored: 'Cafe Central Lisboa',
  },
  {
    name: 'generic, quotes inside a word',
    currency: 'EUR',
    mapping: GENERIC,
    file: 'date,description,amount\n2026-11-03,REF"123"X,-2.50\n',
    stored: 'REF123X',
  },
  {
    name: 'generic, a quote in the bank identifier too',
    currency: 'EUR',
    mapping: withId('ref'),
    file: 'date,description,amount,ref\n2026-11-03,Monitor 27",-2.50,DOC"9\n',
    stored: 'Monitor 27',
  },
  {
    name: 'Millennium BCP',
    currency: 'EUR',
    mapping: MILLENNIUM,
    file: 'Moeda;EUR\n\nData lançamento;Data valor;Descrição;Montante;Tipo;Saldo\n03-11-2026;03-11-2026;LOJA REF"123"X;-2.50;Débito;100.00\n',
    stored: 'LOJA REF123X',
  },
  {
    name: 'Banco do Brasil',
    currency: 'BRL',
    mapping: GENERIC,
    file: '"Data","Lançamento","Detalhes","N° documento","Valor","Tipo Lançamento"\n03/11/2026,Pix,LOJA REF"123"X,0,"-2,50",Saída\n',
    stored: 'Pix LOJA REF123X',
  },
  {
    name: 'Bradesco',
    currency: 'BRL',
    mapping: GENERIC,
    file: 'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)\n03/11/2026;PIX REF"123"X;123;;-2,50;100,00\n',
    stored: 'PIX REF123X 123',
  },
];

describe('lines imported by the previous reader', () => {
  it.each(CASES)('are not booked again: $name', async ({ currency, mapping, file, stored }) => {
    const H = await makeHousehold(prisma, 'QUOTE');
    const accountId = (
      await accounts.create(H.householdId, {
        name: `Conta ${newId().slice(-6)}`,
        kind: 'ASSET',
        type: 'CHECKING',
        currency,
        openingBalance: '100.00',
      })
    ).id;
    const load = () => imports.createBatch(H.householdId, { accountId, filename: 'synthetic.csv', content: file, mapping });
    const confirm = (batch: Awaited<ReturnType<typeof load>>) =>
      imports.confirm(H.householdId, batch.batchId, [{ recordId: batch.records[0]!.id, categoryId: H.expenseCategoryId }]);
    const first = await load();
    expect(await confirm(first)).toMatchObject({ imported: 1 });
    // What the old reader stored for this line.
    const old = await prisma.importedRecord.findUniqueOrThrow({ where: { id: first.records[0]!.id } });
    await prisma.importedRecord.update({
      where: { id: old.id },
      data: {
        parsedDescription: stored,
        externalId: old.externalId?.replaceAll('"', '') ?? null,
        fingerprint: fingerprint({
          accountId,
          date: old.parsedDate,
          amount: '-2.50',
          description: stored,
        }),
      },
    });

    const again = await load();

    expect(again.records[0]!.verdict).toBe('EXACT');
    expect(await confirm(again)).toMatchObject({ imported: 0 });
    expect(await prisma.posting.count({ where: { accountId, transaction: { kind: 'EXPENSE' } } })).toBe(1);
  });
});
