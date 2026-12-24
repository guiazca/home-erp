import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';

/**
 * Avatar do próprio utilizador pela rota HTTP real. Dados sintéticos. Cada utilizador
 * vê só a sua imagem: o id vem da sessão, nunca do URL.
 */
let t: TestApp;
let a: Session;
let b: Session;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]);

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, 'Avatar A');
  b = await signUp(t, 'Avatar B');
});

afterAll(async () => {
  await t?.close();
});

describe('avatar do perfil (HTTP)', () => {
  it('guarda, devolve e remove o avatar só para quem o enviou', async () => {
    await t
      .http()
      .put('/api/v1/profile/avatar')
      .set('Cookie', a.cookie)
      .send({ dataBase64: PNG.toString('base64') })
      .expect(200);

    const mine = await t.http().get('/api/v1/profile/avatar').set('Cookie', a.cookie).expect(200);
    expect(mine.headers['content-type']).toMatch(/^image\/png/);
    expect(Buffer.from(mine.body)).toEqual(PNG);

    await t.http().get('/api/v1/profile/avatar').set('Cookie', b.cookie).expect(404);

    await t.http().delete('/api/v1/profile/avatar').set('Cookie', a.cookie).expect(200);
    await t.http().get('/api/v1/profile/avatar').set('Cookie', a.cookie).expect(404);
  });

  it('recusa conteúdo que não é uma imagem aceite, mesmo que se diga PNG', async () => {
    await t
      .http()
      .put('/api/v1/profile/avatar')
      .set('Cookie', a.cookie)
      .send({ dataBase64: Buffer.from('<svg></svg>').toString('base64') })
      .expect(400);
  });

  it('exige sessão', async () => {
    await t
      .http()
      .put('/api/v1/profile/avatar')
      .send({ dataBase64: PNG.toString('base64') })
      .expect(401);
    await t.http().get('/api/v1/profile/avatar').expect(401);
  });
});
