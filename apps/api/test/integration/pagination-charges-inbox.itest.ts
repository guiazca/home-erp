/** DE-12: paginação das cobranças descartadas e da fila de pendências. Dados sintéticos. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { InboxService } from '../../src/modules/finance/inbox/inbox.controller';
import { newId } from '../../src/shared/id';

const { prisma } = connect();
const recurring = new RecurringService(prisma);
const inbox = new InboxService(prisma, recurring);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

/** Data civil de um índice: cada cobrança de uma regra tem a sua data (chave única por regra). */
const dayOf = (i: number) => new Date(Date.UTC(2020, 0, 1) + i * 86_400_000);

async function makeRule(householdId: string, name: string) {
  const id = newId();
  await prisma.recurringRule.create({
    data: { id, householdId, name, frequency: 'MONTHLY', dayOfMonth: 5, currency: 'EUR', expectedAmount: '10', startDate: dayOf(0) },
  });
  return id;
}

async function dismissedCharges(ruleId: string, count: number) {
  await prisma.expectedCharge.createMany({
    data: Array.from({ length: count }, (_, i) => ({
      id: newId(),
      ruleId,
      dueDate: dayOf(i),
      expectedAmount: '10',
      currency: 'EUR',
      status: 'DISMISSED' as const,
      dismissedAt: new Date('2026-01-01T00:00:00.000Z'),
      dismissReason: `motivo ${i}`,
    })),
  });
}

/** Percorre todas as páginas e devolve os ids pela ordem recebida. */
async function walk<T extends { id: string }>(page: (cursor?: string) => Promise<{ items: T[]; nextCursor: string | null }>) {
  const seen: string[] = [];
  let cursor: string | undefined;
  for (let guard = 0; guard < 100; guard++) {
    const result = await page(cursor);
    seen.push(...result.items.map((i) => i.id));
    if (!result.nextCursor) return seen;
    cursor = result.nextCursor;
  }
  throw new Error('a paginação não terminou');
}

describe('cobranças descartadas de uma regra', () => {
  it('percorre todas as descartadas, mesmo acima de 100, sem repetir nem perder', async () => {
    const H = await makeHousehold(prisma, 'DE12REC');
    const rule = await makeRule(H.householdId, 'Internet');
    await dismissedCharges(rule, 130);

    const seen = await walk((cursor) =>
      recurring.listDismissed(H.householdId, rule, { role: 'OWNER', personId: null }, { limit: 50, cursor }),
    );

    expect(seen).toHaveLength(130);
    expect(new Set(seen).size).toBe(130);
  });

  it('mantém a ordem mais recente primeiro', async () => {
    const H = await makeHousehold(prisma, 'DE12ORD');
    const rule = await makeRule(H.householdId, 'Seguro');
    await dismissedCharges(rule, 3);

    const first = await recurring.listDismissed(H.householdId, rule, { role: 'OWNER', personId: null }, { limit: 10 });
    expect(first.items.map((c) => c.dueDate)).toEqual(['2020-01-03', '2020-01-02', '2020-01-01']);
    expect(first.nextCursor).toBeNull();
  });

  it('o resumo da regra conta todas as descartadas, sem o limite global de 100', async () => {
    const H = await makeHousehold(prisma, 'DE12CNT');
    const big = await makeRule(H.householdId, 'Grande');
    const small = await makeRule(H.householdId, 'Pequena');
    await dismissedCharges(big, 120);
    await dismissedCharges(small, 30);

    const rules = await recurring.list(H.householdId, { role: 'OWNER', personId: null });

    expect(rules.find((r) => r.id === big)?.dismissedCount).toBe(120);
    expect(rules.find((r) => r.id === small)?.dismissedCount).toBe(30);
  });

  it('um cursor de outro household não revela nada', async () => {
    const A = await makeHousehold(prisma, 'DE12ISOA');
    const B = await makeHousehold(prisma, 'DE12ISOB');
    const ruleA = await makeRule(A.householdId, 'Da casa A');
    const ruleB = await makeRule(B.householdId, 'Da casa B');
    await dismissedCharges(ruleA, 3);
    await dismissedCharges(ruleB, 3);
    const aFirst = await recurring.listDismissed(A.householdId, ruleA, { role: 'OWNER', personId: null }, { limit: 1 });
    expect(aFirst.nextCursor).not.toBeNull();

    // B pede a regra dela com um cursor de A: nada, nem posição.
    const result = await recurring.listDismissed(
      B.householdId,
      ruleB,
      { role: 'OWNER', personId: null },
      { limit: 1, cursor: aFirst.nextCursor! },
    );
    expect(result).toEqual({ items: [], nextCursor: null });
  });

  it('uma regra de outro household não é listada', async () => {
    const A = await makeHousehold(prisma, 'DE12RULA');
    const B = await makeHousehold(prisma, 'DE12RULB');
    const ruleA = await makeRule(A.householdId, 'Regra de A');
    await dismissedCharges(ruleA, 2);

    await expect(recurring.listDismissed(B.householdId, ruleA, { role: 'OWNER', personId: null }, { limit: 10 })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('um cursor de outra regra da mesma casa não serve', async () => {
    const H = await makeHousehold(prisma, 'DE12CROSS');
    const one = await makeRule(H.householdId, 'Um');
    const two = await makeRule(H.householdId, 'Dois');
    await dismissedCharges(one, 3);
    await dismissedCharges(two, 3);
    const onePage = await recurring.listDismissed(H.householdId, one, { role: 'OWNER', personId: null }, { limit: 1 });

    const result = await recurring.listDismissed(
      H.householdId,
      two,
      { role: 'OWNER', personId: null },
      { limit: 10, cursor: onePage.nextCursor! },
    );
    expect(result).toEqual({ items: [], nextCursor: null });
  });

  it('um cursor inválido devolve uma página vazia, sem erro', async () => {
    const H = await makeHousehold(prisma, 'DE12BAD');
    const rule = await makeRule(H.householdId, 'Vazia');
    await dismissedCharges(rule, 2);

    const result = await recurring.listDismissed(H.householdId, rule, { role: 'OWNER', personId: null }, { limit: 10, cursor: newId() });
    expect(result).toEqual({ items: [], nextCursor: null });
  });

  it('um limit acima de 200 é limitado a 200 em silêncio', async () => {
    const H = await makeHousehold(prisma, 'DE12MAX');
    const rule = await makeRule(H.householdId, 'Limite');
    await dismissedCharges(rule, 201);

    const page = await recurring.listDismissed(H.householdId, rule, { role: 'OWNER', personId: null }, { limit: 500 });

    expect(page.items).toHaveLength(200);
    expect(page.nextCursor).not.toBeNull();
  });

  it('a contagem da regra ignora cobranças ativas (EXPECTED) e pagas (MATCHED)', async () => {
    const H = await makeHousehold(prisma, 'DE12CNTST');
    const rule = await makeRule(H.householdId, 'Mista');
    await dismissedCharges(rule, 2);
    await prisma.expectedCharge.createMany({
      data: [
        { id: newId(), ruleId: rule, dueDate: dayOf(50), expectedAmount: '10', currency: 'EUR', status: 'EXPECTED' },
        { id: newId(), ruleId: rule, dueDate: dayOf(51), expectedAmount: '10', currency: 'EUR', status: 'MATCHED' },
      ],
    });

    const summary = (await recurring.list(H.householdId, { role: 'OWNER', personId: null })).find((r) => r.id === rule);
    expect(summary?.dismissedCount).toBe(2);
    const page = await recurring.listDismissed(H.householdId, rule, { role: 'OWNER', personId: null }, { limit: 10 });
    expect(page.items).toHaveLength(2);
  });

  it('com mais de 50 descartadas e datas iguais noutra regra, a paginação não repete nem perde e segue a ordem por data', async () => {
    const H = await makeHousehold(prisma, 'DE12TIE');
    const a = await makeRule(H.householdId, 'Empate A');
    const b = await makeRule(H.householdId, 'Empate B');
    // As mesmas datas nas duas regras: a regra A não pode ver as da B.
    await dismissedCharges(a, 120);
    await dismissedCharges(b, 120);

    const seen = await walk((cursor) =>
      recurring.listDismissed(H.householdId, a, { role: 'OWNER', personId: null }, { limit: 50, cursor }),
    );

    // Oráculo: ordem por data. A data é única por regra, por isso a ordem por data basta aqui;
    // este teste não exercita o desempate por id.
    const expected = (
      await prisma.expectedCharge.findMany({ where: { ruleId: a }, orderBy: { dueDate: 'desc' }, select: { id: true } })
    ).map((c) => c.id);
    expect(seen).toHaveLength(120);
    expect(new Set(seen).size).toBe(120);
    expect(seen).toEqual(expected);
  });

  it('a mesma data não se repete dentro de uma regra (chave única ruleId + dueDate)', async () => {
    const H = await makeHousehold(prisma, 'DE12UNQ');
    const rule = await makeRule(H.householdId, 'Única');
    await dismissedCharges(rule, 1);

    await expect(
      prisma.expectedCharge.create({
        data: { id: newId(), ruleId: rule, dueDate: dayOf(0), expectedAmount: '10', currency: 'EUR', status: 'DISMISSED' },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('a linha do cursor que sai do filtro entre duas páginas não faz perder nem repetir', async () => {
    const H = await makeHousehold(prisma, 'DE12CURSOR');
    const rule = await makeRule(H.householdId, 'Cursor');
    await dismissedCharges(rule, 12);

    const first = await recurring.listDismissed(H.householdId, rule, { role: 'OWNER', personId: null }, { limit: 5 });
    const cursorId = first.nextCursor!;
    // Não alcançável pela API: DISMISSED é terminal (nenhuma operação a devolve a EXPECTED/MATCHED).
    // Muda-se o estado por SQL para simular a linha do cursor a sair do filtro.
    await prisma.expectedCharge.update({ where: { id: cursorId }, data: { status: 'MATCHED' } });

    const second = await recurring.listDismissed(H.householdId, rule, { role: 'OWNER', personId: null }, { limit: 5, cursor: cursorId });
    const third = await recurring.listDismissed(
      H.householdId,
      rule,
      { role: 'OWNER', personId: null },
      { limit: 5, cursor: second.nextCursor! },
    );

    const seen = [...first.items, ...second.items, ...third.items].map((c) => c.id);
    const expected = (
      await prisma.expectedCharge.findMany({ where: { ruleId: rule }, orderBy: { dueDate: 'desc' }, select: { id: true } })
    ).map((c) => c.id);
    expect(third.nextCursor).toBeNull();
    expect(seen).toEqual(expected);
  });
});

describe('fila de pendências (inbox)', () => {
  /** Mesma severidade e mesma data de criação: só o desempate por id separa as linhas. */
  async function openItems(householdId: string, count: number, status: 'OPEN' | 'RESOLVED' = 'OPEN') {
    const createdAt = new Date('2026-03-10T12:00:00.000Z');
    await prisma.reviewItem.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        id: newId(),
        householdId,
        kind: 'UNCATEGORIZED',
        severity: 'LOW' as const,
        title: `Pendência ${i}`,
        status,
        createdAt,
      })),
    });
  }

  it('percorre a fila completa, mais de 100 pendências, sem repetir nem perder', async () => {
    const H = await makeHousehold(prisma, 'DE12INB');
    await openItems(H.householdId, 130);

    const seen = await walk((cursor) => inbox.list(H.householdId, { role: 'OWNER', personId: null }, 'OPEN', { limit: 50, cursor }));

    expect(seen).toHaveLength(130);
    expect(new Set(seen).size).toBe(130);
  });

  it('a lista sem paginação devolve no máximo uma página e indica que há mais', async () => {
    const H = await makeHousehold(prisma, 'DE12DEF');
    await openItems(H.householdId, 120);

    const page = await inbox.list(H.householdId, { role: 'OWNER', personId: null });

    expect(page.items).toHaveLength(50);
    expect(page.nextCursor).not.toBeNull();
  });

  it('o estado RESOLVED pagina só as suas pendências', async () => {
    const H = await makeHousehold(prisma, 'DE12RES');
    await openItems(H.householdId, 4, 'RESOLVED');
    await openItems(H.householdId, 4, 'OPEN');

    const seen = await walk((cursor) => inbox.list(H.householdId, { role: 'OWNER', personId: null }, 'RESOLVED', { limit: 3, cursor }));

    expect(seen).toHaveLength(4);
  });

  it('um cursor de outro household não revela nada', async () => {
    const A = await makeHousehold(prisma, 'DE12INBA');
    const B = await makeHousehold(prisma, 'DE12INBB');
    await openItems(A.householdId, 5);
    await openItems(B.householdId, 5);
    const aFirst = await inbox.list(A.householdId, { role: 'OWNER', personId: null }, 'OPEN', { limit: 2 });

    const result = await inbox.list(B.householdId, { role: 'OWNER', personId: null }, 'OPEN', { limit: 2, cursor: aFirst.nextCursor! });
    expect(result).toEqual({ items: [], nextCursor: null });
  });

  it('um cursor inválido devolve uma página vazia, sem erro', async () => {
    const H = await makeHousehold(prisma, 'DE12INBBAD');
    await openItems(H.householdId, 2);

    const result = await inbox.list(H.householdId, { role: 'OWNER', personId: null }, 'OPEN', { limit: 10, cursor: newId() });
    expect(result).toEqual({ items: [], nextCursor: null });
  });

  it('um status desconhecido ou repetido cai no ramo RESOLVED, como em origin/main', async () => {
    const H = await makeHousehold(prisma, 'DE12STA');
    await openItems(H.householdId, 2, 'RESOLVED');
    await openItems(H.householdId, 2, 'OPEN');
    const resolved = (await prisma.reviewItem.findMany({ where: { householdId: H.householdId, status: 'RESOLVED' }, select: { id: true } }))
      .map((r) => r.id)
      .sort();

    // Valores que o controller pode passar: texto fora do enum, e o array que o Express cria para parâmetros repetidos.
    for (const status of ['FOO', ['OPEN', 'ALL']]) {
      const page = await inbox.list(H.householdId, { role: 'OWNER', personId: null }, status as never, { limit: 10 });
      expect(page.items.map((i) => i.id).sort()).toEqual(resolved);
    }
  });

  it('resolver a linha do cursor entre duas páginas não faz saltar nem repetir (Carregar mais)', async () => {
    const H = await makeHousehold(prisma, 'DE12INBCUR');
    await openItems(H.householdId, 120);
    // Oráculo: a ordem da fila antes de qualquer alteração.
    const before = (
      await prisma.reviewItem.findMany({
        where: { householdId: H.householdId, status: 'OPEN' },
        orderBy: [{ severity: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true },
      })
    ).map((r) => r.id);

    const first = await inbox.list(H.householdId, { role: 'OWNER', personId: null }, 'OPEN', { limit: 50 });
    const cursorId = first.nextCursor!;
    expect(first.items[49]!.id).toBe(cursorId);
    // O utilizador resolve o último item da página 1, que é o cursor.
    await prisma.reviewItem.update({ where: { id: cursorId }, data: { status: 'RESOLVED' } });

    // «Carregar mais» continua a partir do cursor já resolvido.
    const rest: string[] = [];
    let cursor: string | null = cursorId;
    for (let guard = 0; cursor && guard < 100; guard++) {
      const page = await inbox.list(H.householdId, { role: 'OWNER', personId: null }, 'OPEN', { limit: 50, cursor });
      rest.push(...page.items.map((i) => i.id));
      cursor = page.nextCursor;
    }

    expect([...first.items.map((i) => i.id), ...rest]).toEqual(before);
  });
});
