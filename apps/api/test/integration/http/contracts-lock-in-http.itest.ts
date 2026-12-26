/**
 * Fidelização de contratos pelo HTTP real: a duração em meses e a data final, a exclusão mútua
 * das duas formas, a leitura do prazo gravado e a limpeza. Não existia teste de integração
 * para esta regra, que decide prazos de cancelamento.
 *
 * Dados sintéticos; datas fixas em 2026.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';

let t: TestApp;
let a: Session;
let b: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, 'Lock A');
  b = await signUp(t, 'Lock B');
});

afterAll(async () => {
  await t?.close();
});

async function providerOf(s: Session): Promise<string> {
  const res = await t
    .http()
    .post('/api/v1/finance/providers')
    .set('Cookie', s.cookie)
    .send({ name: `Operador ${randomUUID().slice(0, 8)}`, serviceType: 'INTERNET', country: 'PT' })
    .expect(201);
  return res.body.id as string;
}

async function contractOf(s: Session, body: Record<string, unknown>): Promise<{ id: string }> {
  const res = await t
    .http()
    .post('/api/v1/finance/contracts')
    .set('Cookie', s.cookie)
    .send({ providerId: await providerOf(s), name: 'Plano fidelizado', currency: 'EUR', startDate: '2026-01-01', ...body })
    // A refused creation must fail here, not later as a match against undefined.
    .expect(201);
  return res.body as { id: string };
}

async function readBack(s: Session, id: string) {
  const list = await t.http().get('/api/v1/finance/contracts').set('Cookie', s.cookie).expect(200);
  return (list.body as Array<Record<string, unknown>>).find((c) => c.id === id)!;
}

describe('fidelização: duração e data final', () => {
  it('uma duração de 12 meses a partir de 1 de janeiro acaba a 31 de dezembro, e lê-se de volta como 12 meses', async () => {
    const created = await contractOf(a, { lockInMonths: 12 });
    const c = await readBack(a, created.id);
    expect(c).toMatchObject({ lockInUntil: '2026-12-31', lockInMonths: 12 });
  });

  it('uma data final escrita diretamente lê-se de volta como o número de meses que fecha', async () => {
    const created = await contractOf(a, { lockInUntil: '2027-12-31', startDate: '2026-01-01' });
    const c = await readBack(a, created.id);
    expect(c).toMatchObject({ lockInUntil: '2027-12-31', lockInMonths: 24 });
  });

  it('sem fidelização, nada fica gravado', async () => {
    const created = await contractOf(a, {});
    expect(await readBack(a, created.id)).toMatchObject({ lockInUntil: null, lockInMonths: null });
  });

  it('a data final e a duração não se aceitam juntas: nenhuma das duas se perde em silêncio', async () => {
    const res = await t
      .http()
      .post('/api/v1/finance/contracts')
      .set('Cookie', a.cookie)
      .send({
        providerId: await providerOf(a),
        name: 'Dupla',
        currency: 'EUR',
        startDate: '2026-01-01',
        lockInMonths: 6,
        lockInUntil: '2026-06-30',
      })
      .expect(400);
    expect(res.body).toMatchObject({ messageCode: 'CONTRACT_LOCK_IN_EXCLUSIVE' });
  });

  it('a duração acima do máximo (120 meses) é recusada pela validação', async () => {
    await t
      .http()
      .post('/api/v1/finance/contracts')
      .set('Cookie', a.cookie)
      .send({ providerId: await providerOf(a), name: 'Demasiado', currency: 'EUR', startDate: '2026-01-01', lockInMonths: 121 })
      .expect(400);
  });
});

describe('fidelização: alterar e limpar', () => {
  it('alterar a duração recalcula a data final, e null limpa as duas', async () => {
    const created = await contractOf(a, { lockInMonths: 12 });

    await t.http().patch(`/api/v1/finance/contracts/${created.id}`).set('Cookie', a.cookie).send({ lockInMonths: 24 }).expect(204);
    expect(await readBack(a, created.id)).toMatchObject({ lockInUntil: '2027-12-31', lockInMonths: 24 });

    await t.http().patch(`/api/v1/finance/contracts/${created.id}`).set('Cookie', a.cookie).send({ lockInMonths: null }).expect(204);
    expect(await readBack(a, created.id)).toMatchObject({ lockInUntil: null, lockInMonths: null });
  });

  it('alterar a duração e a data final no mesmo pedido é recusado, e o contrato fica como estava', async () => {
    const created = await contractOf(a, { lockInMonths: 12 });
    const res = await t
      .http()
      .patch(`/api/v1/finance/contracts/${created.id}`)
      .set('Cookie', a.cookie)
      .send({ lockInMonths: 6, lockInUntil: '2026-06-30' })
      .expect(400);
    expect(res.body).toMatchObject({ messageCode: 'CONTRACT_LOCK_IN_EXCLUSIVE' });
    expect(await readBack(a, created.id)).toMatchObject({ lockInUntil: '2026-12-31', lockInMonths: 12 });
  });

  it('a casa B não altera a fidelização de um contrato da casa A (404)', async () => {
    const created = await contractOf(a, { lockInMonths: 12 });
    await t.http().patch(`/api/v1/finance/contracts/${created.id}`).set('Cookie', b.cookie).send({ lockInMonths: 1 }).expect(404);
    expect(await readBack(a, created.id)).toMatchObject({ lockInUntil: '2026-12-31', lockInMonths: 12 });
  });
});
