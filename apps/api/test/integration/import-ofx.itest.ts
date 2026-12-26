/**
 * Extrato OFX pelo pipeline real de importação, contra PostgreSQL: a moeda tem de coincidir com
 * a conta, as linhas válidas tornam-se movimentos com montantes exatos, uma data impossível fica
 * como exceção (nunca é inferida), e reimportar o mesmo ficheiro não duplica.
 *
 * Antes deste ficheiro, o leitor OFX só tinha testes unitários: nenhum teste ia até à base.
 * Dados sintéticos: beneficiários, montantes e identificadores inventados.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold, sumAmounts } from './helpers';
import { refusalOf } from './refusal-text';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';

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
  H = await makeHousehold(prisma, 'OFX');
});
afterAll(async () => {
  await prisma.$disconnect();
});

/** Extrato sintético em SGML 1.x, como o banco o exporta. Três linhas: duas válidas e uma com data impossível. */
function statement(currency = 'EUR'): string {
  const header = [
    'OFXHEADER:100',
    'DATA:OFXSGML',
    'VERSION:102',
    'SECURITY:NONE',
    'ENCODING:USASCII',
    'CHARSET:1252',
    'COMPRESSION:NONE',
    'OLDFILEUID:NONE',
    'NEWFILEUID:NONE',
  ];
  const body = `<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>${currency}
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261114
<TRNAMT>-100.00
<FITID>ofx-it-001
<NAME>Supermercado Teste
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261115
<TRNAMT>500.00
<FITID>ofx-it-002
<NAME>Salario Teste
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261332
<TRNAMT>-5.00
<FITID>ofx-it-003
<NAME>Data impossivel
</STMTTRN>
</BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;
  return `${header.join('\n')}\n\n${body}\n`;
}

const account = (currency: string) =>
  accounts.create(H.householdId, {
    name: `Conta ${currency} ${Math.random().toString(36).slice(2, 6)}`,
    kind: 'ASSET',
    type: 'CHECKING',
    currency,
    openingBalance: '1000.00',
  });

const upload = (accountId: string, content: string) =>
  imports.createBatch(H.householdId, {
    accountId,
    filename: 'extrato-sintetico.ofx',
    content,
    mapping: { date: 'date', description: 'description', amount: 'amount' },
  });

/** Soma dos movimentos da conta (postings), em decimal exato. */
async function netOf(accountId: string): Promise<string> {
  const rows = await prisma.posting.findMany({ where: { accountId }, select: { amount: true } });
  return sumAmounts(rows.map((r) => r.amount)).toFixed(2);
}

describe('extrato OFX: moeda e conta', () => {
  it('um extrato em USD não entra numa conta em EUR, e nada fica guardado', async () => {
    const eur = await account('EUR');
    const batchesBefore = await prisma.importBatch.count({ where: { householdId: H.householdId, accountId: eur.id } });

    const message = await refusalOf(upload(eur.id, statement('USD')));

    expect(message).toMatch(/moeda|USD/i);
    expect(await prisma.importBatch.count({ where: { householdId: H.householdId, accountId: eur.id } })).toBe(batchesBefore);
  });
});

describe('extrato OFX: metadados (auditoria financeira, FIN-016)', () => {
  it('grava o formato ofx e o tipo do OFX', async () => {
    const conta = await account('EUR');
    const batch = await upload(conta.id, statement('EUR'));
    const stored = await prisma.importBatch.findUniqueOrThrow({
      where: { id: batch.batchId },
      select: { format: true, file: { select: { mimeDeclared: true } } },
    });
    expect(stored).toEqual({ format: 'ofx', file: { mimeDeclared: 'application/x-ofx' } });
  });
});

describe('extrato OFX: linhas, datas e montantes', () => {
  it('as linhas válidas chegam com montantes exatos (seis casas, MONEY_SCALE); a data impossível é uma exceção sem data inferida', async () => {
    const conta = await account('EUR');
    const batch = await upload(conta.id, statement('EUR'));

    expect(batch.records).toHaveLength(3);
    const byId = (id: string) => batch.records.find((r) => r.externalId === id)!;

    expect(byId('ofx-it-001')).toMatchObject({ amount: '-100.000000', description: 'Supermercado Teste', date: '2026-11-14', errors: [] });
    expect(byId('ofx-it-002')).toMatchObject({ amount: '500.000000', description: 'Salario Teste', date: '2026-11-15', errors: [] });

    const bad = byId('ofx-it-003');
    expect(bad.date).toBeNull();
    expect(bad.errors.length).toBeGreaterThan(0);
  });

  it('confirmar as linhas válidas lança exatamente a sua soma na conta (+400,00), sem a linha inválida', async () => {
    const conta = await account('EUR');
    const batch = await upload(conta.id, statement('EUR'));
    const before = await netOf(conta.id);

    const clean = batch.records.filter((r) => r.externalId === 'ofx-it-001' || r.externalId === 'ofx-it-002');
    const result = await imports.confirm(
      H.householdId,
      batch.batchId,
      clean.map((r) => ({ recordId: r.id, categoryId: Number(r.amount) > 0 ? H.incomeCategoryId : H.expenseCategoryId })),
    );

    expect(result.imported).toBe(2);
    const after = await netOf(conta.id);
    expect(sumAmounts([after, `-${before}`]).toFixed(2)).toBe('400.00');
  });

  it('reimportar o mesmo extrato assinala as linhas como duplicadas, e não as confirma duas vezes', async () => {
    const conta = await account('EUR');
    const first = await upload(conta.id, statement('EUR'));
    const clean = first.records.filter((r) => r.externalId === 'ofx-it-001' || r.externalId === 'ofx-it-002');
    await imports.confirm(
      H.householdId,
      first.batchId,
      clean.map((r) => ({ recordId: r.id, categoryId: Number(r.amount) > 0 ? H.incomeCategoryId : H.expenseCategoryId })),
    );

    const again = await upload(conta.id, statement('EUR'));
    const verdict = (id: string) => again.records.find((r) => r.externalId === id)!.verdict;
    expect(verdict('ofx-it-001')).not.toBe('NEW');
    expect(verdict('ofx-it-002')).not.toBe('NEW');
  });
});
