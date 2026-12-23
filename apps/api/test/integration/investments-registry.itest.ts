import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { PortfoliosService } from '../../src/modules/finance/investments/portfolios.service';
import { AssetsService } from '../../src/modules/finance/investments/assets.service';
import { newId } from '../../src/shared/id';

const { prisma } = connect();
const portfolios = new PortfoliosService(prisma);
const assets = new AssetsService(prisma);

let A: Awaited<ReturnType<typeof makeHousehold>>;
let B: Awaited<ReturnType<typeof makeHousehold>>;
let instA: string;
let instB: string;
beforeAll(async () => {
  await prisma.$connect();
  A = await makeHousehold(prisma, 'INV-A');
  B = await makeHousehold(prisma, 'INV-B');
  instA = newId();
  instB = newId();
  await prisma.institution.createMany({
    data: [
      { id: instA, householdId: A.householdId, name: 'Corretora Ficticia A', country: 'BR' },
      { id: instB, householdId: B.householdId, name: 'Corretora Ficticia B', country: 'BR' },
    ],
  });
});
afterAll(async () => {
  await prisma.$disconnect();
});

let n = 0;
const uniq = (p: string) => `${p} ${Date.now().toString(36)}${++n}`;
const ledgerCounts = async (householdId: string) => ({
  accounts: await prisma.financialAccount.count({ where: { householdId } }),
  transactions: await prisma.transaction.count({ where: { householdId } }),
  postings: await prisma.posting.count({ where: { transaction: { householdId } } }),
  categories: await prisma.category.count({ where: { householdId } }),
});

describe('portfolios', () => {
  it('creates, edits and lists a portfolio in BRL with audit, never touching the ledger', async () => {
    const before = await ledgerCounts(A.householdId);
    const name = uniq('Carteira');
    const p = await portfolios.create(A.householdId, { name: `  ${name}  `, institutionId: instA });
    expect(p.name).toBe(name);
    expect(p.currency).toBe('BRL');
    expect(p.status).toBe('ACTIVE');

    const renamed = await portfolios.update(A.householdId, p.id, { name: `${name} v2`, institutionId: null });
    expect(renamed.name).toBe(`${name} v2`);
    expect(renamed.institutionId).toBeNull();
    expect((await portfolios.list(A.householdId)).some((x) => x.id === p.id)).toBe(true);

    const events = await prisma.auditEvent.findMany({ where: { entityId: p.id }, orderBy: { id: 'asc' } });
    expect(events.map((e) => e.action)).toEqual(['investment.portfolio.created', 'investment.portfolio.updated']);
    expect(events[1]!.changedFields.sort()).toEqual(['institutionId', 'name']);
    expect(await ledgerCounts(A.householdId)).toEqual(before);
  });

  it('refuses blank and duplicate names (409, never a server error), including under concurrency', async () => {
    const name = uniq('Dup');
    await expect(portfolios.create(A.householdId, { name: '   ' })).rejects.toBeInstanceOf(BadRequestException);
    await portfolios.create(A.householdId, { name });
    await expect(portfolios.create(A.householdId, { name })).rejects.toBeInstanceOf(ConflictException);

    const race = uniq('Race');
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => portfolios.create(A.householdId, { name: race })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results) if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(ConflictException);
    expect(await prisma.investmentPortfolio.count({ where: { householdId: A.householdId, name: race } })).toBe(1);
  });

  it('the same name may exist in another household', async () => {
    const name = uniq('Mesmo nome');
    await portfolios.create(A.householdId, { name });
    await expect(portfolios.create(B.householdId, { name })).resolves.toBeTruthy();
  });

  it('archives and reactivates preserving the record; twice is refused; concurrent archive audits once', async () => {
    const p = await portfolios.create(A.householdId, { name: uniq('Arquivo') });
    await portfolios.archive(A.householdId, p.id);
    expect((await portfolios.findOne(A.householdId, p.id)).status).toBe('ARCHIVED');
    await expect(portfolios.archive(A.householdId, p.id)).rejects.toBeInstanceOf(BadRequestException);
    // Arquivada continua a ser legível e editável no nome (histórico não se apaga).
    expect((await portfolios.list(A.householdId, 'ARCHIVED')).some((x) => x.id === p.id)).toBe(true);
    await portfolios.reactivate(A.householdId, p.id);

    const results = await Promise.allSettled([portfolios.archive(A.householdId, p.id), portfolios.archive(A.householdId, p.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.auditEvent.count({ where: { entityId: p.id, action: 'investment.portfolio.archived' } })).toBe(2); // o arquivo inicial + exatamente um da corrida
  });

  it('only accepts institutions of the same household', async () => {
    await expect(portfolios.create(A.householdId, { name: uniq('X'), institutionId: instB })).rejects.toBeInstanceOf(NotFoundException);
    const p = await portfolios.create(A.householdId, { name: uniq('Y') });
    await expect(portfolios.update(A.householdId, p.id, { institutionId: instB })).rejects.toBeInstanceOf(NotFoundException);
    expect((await portfolios.listInstitutions(A.householdId)).map((i) => i.id)).toEqual([instA]);
  });

  it("isolates households: B cannot read, edit or archive A's portfolio, and B's list excludes it", async () => {
    const p = await portfolios.create(A.householdId, { name: uniq('Privada') });
    await expect(portfolios.findOne(B.householdId, p.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(portfolios.update(B.householdId, p.id, { name: 'hack' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(portfolios.archive(B.householdId, p.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(portfolios.reactivate(B.householdId, p.id)).rejects.toBeInstanceOf(NotFoundException);
    expect((await portfolios.list(B.householdId)).some((x) => x.id === p.id)).toBe(false);
    const after = await portfolios.findOne(A.householdId, p.id);
    expect(after.name).toBe(p.name);
    expect(after.status).toBe('ACTIVE');
  });
});

describe('assets', () => {
  it('registers Brazilian asset classes with normalised codes and BRL', async () => {
    const code = `PETR${Date.now().toString().slice(-6)}`;
    const stock = await assets.create(A.householdId, { assetClass: 'ACAO', code: code.toLowerCase(), name: 'Acao Ficticia' });
    expect(stock.code).toBe(code);
    expect(stock.currency).toBe('BRL');

    const cdb = await assets.create(A.householdId, {
      assetClass: 'CDB',
      name: uniq('CDB Banco Ficticio'),
      issuer: 'Banco Ficticio S.A.',
      maturityDate: '2031-05-20',
      indexer: 'CDI',
      rateNote: '102% do CDI (informado)',
    });
    expect(cdb.maturityDate?.toISOString().slice(0, 10)).toBe('2031-05-20');
    expect(cdb.code).toBeNull();

    for (const [assetClass, c] of [
      ['FII', 'MXFI'],
      ['ETF', 'BOVX'],
      ['TESOURO_DIRETO', undefined],
      ['LCI', undefined],
      ['LCA', undefined],
      ['FUNDO', undefined],
    ] as const) {
      await expect(
        assets.create(A.householdId, {
          assetClass,
          code: c ? `${c}${Date.now().toString().slice(-5)}` : undefined,
          name: uniq(assetClass),
        }),
      ).resolves.toBeTruthy();
    }
  });

  it('enforces per-class rules and rejects duplicates (409), also concurrently', async () => {
    await expect(assets.create(A.householdId, { assetClass: 'FII', name: 'Sem ticker' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(assets.create(A.householdId, { assetClass: 'ACAO', code: 'AB 1', name: 'Ticker invalido' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      assets.create(A.householdId, { assetClass: 'ACAO', code: 'ZZZZ3', name: 'Com vencimento', maturityDate: '2030-01-01' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const code = `DUP${Date.now().toString().slice(-6)}`;
    await assets.create(A.householdId, { assetClass: 'ACAO', code, name: 'Primeiro' });
    await expect(assets.create(A.householdId, { assetClass: 'ACAO', code, name: 'Segundo' })).rejects.toBeInstanceOf(ConflictException);
    // Mesma classe noutro household, ou outra classe com o mesmo código: permitido.
    await expect(assets.create(B.householdId, { assetClass: 'ACAO', code, name: 'Outro household' })).resolves.toBeTruthy();
    await expect(assets.create(A.householdId, { assetClass: 'ETF', code, name: 'Outra classe' })).resolves.toBeTruthy();

    const race = `RACE${Date.now().toString().slice(-6)}`;
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () => assets.create(A.householdId, { assetClass: 'FII', code: race, name: 'Corrida' })),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results) if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(ConflictException);
  });

  it('allows several fixed-income assets without a code (NULLs do not collide)', async () => {
    await assets.create(A.householdId, { assetClass: 'CDB', name: uniq('CDB 1') });
    await assets.create(A.householdId, { assetClass: 'CDB', name: uniq('CDB 2') });
  });

  it('edits descriptive fields only, re-validating the class rules; class and code are immutable', async () => {
    const cdb = await assets.create(A.householdId, { assetClass: 'CDB', name: uniq('CDB') });
    const edited = await assets.update(A.householdId, cdb.id, {
      rateNote: '110% do CDI',
      maturityDate: '2032-01-10',
      name: 'CDB renomeado',
    });
    expect(edited.rateNote).toBe('110% do CDI');
    expect(edited.assetClass).toBe('CDB');
    expect(await assets.update(A.householdId, cdb.id, { rateNote: null })).toMatchObject({ rateNote: null });

    const code = `ED${Date.now().toString().slice(-6)}`;
    const stock = await assets.create(A.householdId, { assetClass: 'ACAO', code, name: 'Acao' });
    await expect(assets.update(A.householdId, stock.id, { indexer: 'CDI' })).rejects.toBeInstanceOf(BadRequestException);
    expect((await assets.findOne(A.householdId, stock.id)).code).toBe(code);

    const events = await prisma.auditEvent.findMany({ where: { entityId: cdb.id }, orderBy: { id: 'asc' } });
    expect(events.map((e) => e.action)).toEqual(['investment.asset.created', 'investment.asset.updated', 'investment.asset.updated']);
  });

  it('archives and reactivates, keeping the record and its place in the unique code space', async () => {
    const code = `ARQ${Date.now().toString().slice(-6)}`;
    const a = await assets.create(A.householdId, { assetClass: 'ACAO', code, name: 'Arquivavel' });
    await assets.archive(A.householdId, a.id);
    expect((await assets.list(A.householdId, { status: 'ARCHIVED' })).some((x) => x.id === a.id)).toBe(true);
    expect((await assets.list(A.householdId, { status: 'ACTIVE' })).some((x) => x.id === a.id)).toBe(false);
    await expect(assets.archive(A.householdId, a.id)).rejects.toBeInstanceOf(BadRequestException);
    // O código continua reservado: um ativo arquivado não se recria com o mesmo código.
    await expect(assets.create(A.householdId, { assetClass: 'ACAO', code, name: 'Duplicado' })).rejects.toBeInstanceOf(ConflictException);
    await assets.reactivate(A.householdId, a.id);
    expect((await assets.findOne(A.householdId, a.id)).status).toBe('ACTIVE');
  });

  it('filters by class and text, scoped to the household', async () => {
    const marker = `FILT${Date.now().toString().slice(-6)}`;
    await assets.create(A.householdId, { assetClass: 'FUNDO', name: `Fundo ${marker}` });
    await assets.create(B.householdId, { assetClass: 'FUNDO', name: `Fundo ${marker} de B` });
    const found = await assets.list(A.householdId, { assetClass: 'FUNDO', q: marker.toLowerCase() });
    expect(found).toHaveLength(1);
    expect(found[0]!.householdId).toBe(A.householdId);
  });

  it('isolates households on read, edit and archive', async () => {
    const a = await assets.create(A.householdId, { assetClass: 'OUTRO', name: uniq('Privado') });
    await expect(assets.findOne(B.householdId, a.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(assets.update(B.householdId, a.id, { name: 'hack' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(assets.archive(B.householdId, a.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(assets.reactivate(B.householdId, a.id)).rejects.toBeInstanceOf(NotFoundException);
    expect(await assets.findOne(A.householdId, a.id)).toMatchObject({ name: a.name, status: 'ACTIVE' });
  });
});

describe('database guards', () => {
  it('rejects non-BRL currency and a listed asset without code even bypassing the application', async () => {
    await expect(
      prisma.investmentPortfolio.create({ data: { id: newId(), householdId: A.householdId, name: uniq('USD'), currency: 'USD' } }),
    ).rejects.toThrow();
    await expect(
      prisma.investmentAsset.create({
        data: { id: newId(), householdId: A.householdId, assetClass: 'ACAO', name: 'Sem codigo', currency: 'BRL' },
      }),
    ).rejects.toThrow();
  });
});

describe('investment audit (audit leftover of 26/11)', () => {
  it('records who acted, on creation, change and status', async () => {
    const H = await makeHousehold(prisma, 'INV-ACTOR');
    const actor = newId();
    const portfolios = new PortfoliosService(prisma);
    const created = await portfolios.create(H.householdId, { name: 'Carteira' }, actor);
    await portfolios.update(H.householdId, created.id, { name: 'Outra' }, actor);
    await portfolios.archive(H.householdId, created.id, actor);
    const events = await prisma.auditEvent.findMany({ where: { householdId: H.householdId, entityType: 'InvestmentPortfolio' } });
    expect(events.map((e) => e.actorId)).toEqual([actor, actor, actor]);
  });
});
