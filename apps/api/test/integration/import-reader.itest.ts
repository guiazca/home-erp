import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { refusalOf } from './refusal-text';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';

// R2.6, the strict statement reader, against a real database. Synthetic data only.
const { prisma, ledger, accounts, cards, transactions } = connect();
const blobs = new Map<string, Buffer>();
const storage = {
  put: (h: string, k: string, d: Buffer) => Promise.resolve(void blobs.set(`${h}/${k}`, d)),
  get: (h: string, k: string) => Promise.resolve(blobs.get(`${h}/${k}`)!),
  delete: (h: string, k: string) => Promise.resolve(void blobs.delete(`${h}/${k}`)),
  exists: (h: string, k: string) => Promise.resolve(blobs.has(`${h}/${k}`)),
  checksum: () => Promise.resolve('x'),
};
const imports = new ImportsService(prisma, ledger, storage as never, cards, transactions);

let H: Awaited<ReturnType<typeof makeHousehold>>;
beforeAll(async () => {
  await prisma.$connect();
  H = await makeHousehold(prisma, 'R26');
});
afterAll(async () => {
  await prisma.$disconnect();
});

// The body as the web builds it for a generic file in single-amount mode.
const MAPPING = { date: 'date', description: 'description', amount: 'amount', dateFormat: 'DMY', decimalSeparator: ',' } as const;
const account = (currency = 'EUR') =>
  accounts.create(H.householdId, { name: `Conta ${currency}`, kind: 'ASSET', type: 'CHECKING', currency, openingBalance: '1000.00' });
const upload = (accountId: string, content: string, mapping: object = MAPPING) =>
  imports.createBatch(H.householdId, { accountId, filename: 'extrato.csv', content, mapping: mapping as never });
const confirmAll = (batch: Awaited<ReturnType<typeof upload>>) =>
  imports.confirm(
    H.householdId,
    batch.batchId,
    batch.records.map((r) => ({
      recordId: r.id,
      categoryId: Number(r.amount) > 0 ? H.incomeCategoryId : H.expenseCategoryId,
    })),
  );
const booked = async (accountId: string) =>
  (await prisma.posting.findMany({ where: { accountId, transaction: { importedRecord: { isNot: null } } } }))
    .map((p) => p.amount.toFixed(2))
    .sort();
const stored = () =>
  Promise.all([
    prisma.importBatch.count({ where: { householdId: H.householdId } }),
    prisma.fileObject.count({ where: { householdId: H.householdId } }),
    Promise.resolve(blobs.size),
  ]);

describe('strict statement reader (PostgreSQL)', () => {
  it('accounts for every physical line and books only the lines it understood, even if all are confirmed', async () => {
    const acc = await account();
    const content = [
      'date;description;amount', // 1
      '01/10/2026;TV 55" EXEMPLO;-10,00', // 2
      '', // 3
      '02/10/2026;"aspas sem fecho;-500,00', // 4
      '03/10/2026;MONITOR 27" EXEMPLO;-30,00', // 5
      '04/10/2026;PONTO TROCADO;-20.40', // 6
      '05/10/2026;SEPARADOR; A MAIS;-45,00', // 7
      '06/10/202;ANO CURTO;-1,00', // 8
      '07/10/2026;SUFIXO;12,50 D', // 9
      '08/10/2026;ULTIMA;-4,00\r09/10/2026;DEPOIS DE CR;-5,00', // 10, 11
      '',
    ].join('\n');
    const batch = await upload(acc.id, content);

    const lines = [...batch.records.map((r) => r.lineNumber), ...batch.skippedLines.map((s) => s.lineNumber)];
    expect(batch.physicalLines).toBe(11);
    expect(lines.sort((a, b) => a - b)).toEqual(Array.from({ length: 11 }, (_, i) => i + 1));

    const result = await confirmAll(batch);
    expect(result.imported).toBe(4);
    expect(await booked(acc.id)).toEqual(['-10.00', '-30.00', '-4.00', '-5.00']);

    // The original file and every original line survive.
    const saved = await prisma.importBatch.findUniqueOrThrow({
      where: { id: batch.batchId },
      include: { file: true, records: { orderBy: { lineNumber: 'asc' } } },
    });
    expect(blobs.get(`${H.householdId}/${saved.file!.storageKey}`)!.toString('utf8')).toBe(content);
    expect((saved.records.find((r) => r.lineNumber === 7)!.rawData as Record<string, string>)['__line']).toBe(
      '05/10/2026;SEPARADOR; A MAIS;-45,00',
    );

    // Reading the preview again never makes a refused line importable.
    const again = await imports.getPreview(H.householdId, batch.batchId, { role: 'OWNER', personId: null });
    const refused = new Set(batch.records.filter((r) => r.errors.length > 0).map((r) => r.id));
    expect(refused.size).toBe(5);
    for (const record of again.records.filter((r) => refused.has(r.id))) {
      expect(record.date === null || record.amount === null).toBe(true);
    }
  });

  it('answers 400, not 500, to text PostgreSQL cannot store, and stores nothing', async () => {
    const acc = await account();
    const before = await stored();
    for (const bad of ['A\u0000B', 'A\ud800B']) {
      await expect(upload(acc.id, `date;description;amount\n01/10/2026;${bad};-1,00`)).rejects.toMatchObject({ status: 400 });
    }
    await expect(
      imports.createBatch(H.householdId, {
        accountId: acc.id,
        filename: 'a\u0000.csv',
        content: 'date;description;amount\n01/10/2026;A;-1,00',
        mapping: MAPPING,
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(await stored()).toEqual(before);
  });

  it('keeps an over-long amount or identifier from failing the whole file', async () => {
    const acc = await account();
    const batch = await upload(
      acc.id,
      `date;description;amount;id\n01/10/2026;A;-999999999999999999999,00;1\n01/10/2026;B;-1,00;${'x'.repeat(10_000)}\n01/10/2026;C;-2,00;3`,
      { ...MAPPING, externalId: 'id' },
    );
    expect((await confirmAll(batch)).imported).toBe(1);
    expect(await booked(acc.id)).toEqual(['-2.00']);
  });

  it('never books a statement or a line of another currency at 1:1', async () => {
    const acc = await account('BRL');
    const before = await stored();
    const millennium =
      'Moeda:;EUR\n\nData lançamento;Data valor;Descrição;Montante;Tipo;Saldo\n02-10-2026;02-10-2026;COMPRA EXEMPLO;-3.29;Débito;996.71';
    await expect(
      await refusalOf(
        upload(acc.id, millennium, {
          date: 'Data lançamento',
          description: 'Descrição',
          amount: 'Montante',
          dateFormat: 'DMY',
          decimalSeparator: '.',
        }),
      ),
    ).toMatch(/moedas diferentes nunca se somam/);
    expect(await stored()).toEqual(before);

    const batch = await upload(
      acc.id,
      'date;description;amount;cur\n01/10/2026;A;-1,00;EUR\n01/10/2026;B;€ -2,00;\n01/10/2026;C;R$ -3,00;BRL',
      {
        ...MAPPING,
        currency: 'cur',
      },
    );
    const result = await confirmAll(batch);
    // The EUR line is refused again at confirmation, with the reason; so is the line the reader refused.
    expect(result.errors.map((e) => e.message)).toEqual([
      'A linha está em EUR e a conta em BRL.',
      'A linha não foi lida do ficheiro e não pode ser importada.',
    ]);
    expect(await booked(acc.id)).toEqual(['-3.00']);
  });

  it('IMP-015: rejects Millennium statements without explicit currency metadata to prevent silent 1:1 conversions', async () => {
    // A Millennium statement without "Moeda:" field must be rejected to prevent silently recording
    // EUR as BRL at 1:1 rate (IMP-015 defect). The statement format itself is identifiable as Millennium
    // by the table structure (Data lançamento, Montante, Saldo). Without explicit currency metadata,
    // we cannot safely determine if it matches the account currency.
    const acc = await account('BRL');
    const before = await stored();

    // Millennium format statement WITHOUT "Moeda:" metadata - structure alone identifies it as Millennium
    const millenniumNoMoeda =
      'Data lançamento;Data valor;Descrição;Montante;Tipo;Saldo\n02-10-2026;02-10-2026;COMPRA EXEMPLO;-3.29;Débito;996.71';

    // FIX: This should throw an error because Millennium statements without currency metadata are ambiguous
    await expect(
      await refusalOf(
        upload(acc.id, millenniumNoMoeda, {
          date: 'Data lançamento',
          description: 'Descrição',
          amount: 'Montante',
          dateFormat: 'DMY',
          decimalSeparator: '.',
        }),
      ),
    ).toMatch(/moeda/);

    expect(await stored()).toEqual(before);
  });

  it('books a Banco do Brasil "D" value as a debit, in agreement with the statement balance', async () => {
    const acc = await account('BRL');
    const batch = await upload(
      acc.id,
      [
        'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento',
        '30/09/2026,Saldo Anterior,,0,"1.000,00",',
        '01/10/2026,Compra,LOJA EXEMPLO,1,"60,00 D",',
        '02/10/2026,Saldo Devedor - juros,EXEMPLO,2,"-7,00",Saída',
        '01/10/2026,S A L D O,,0,"940,00",',
      ].join('\n'),
    );
    expect(batch.warnings).toEqual([{ code: 'IMPORT_WARNING_BALANCE_SKIPPED' }]);
    expect(batch.records.map((r) => [r.lineNumber, r.amount, r.errors.length])).toEqual([
      [3, '-60.000000', 0],
      [4, null, 1],
    ]);
    await confirmAll(batch);
    expect(await booked(acc.id)).toEqual(['-60.00']);
  });
});
