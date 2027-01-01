import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect } from '../helpers';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';

/**
 * Limite de tentativas de login pela rota HTTP real (ADR-0025, ACCOUNT_LIMIT = 8
 * por conta e endereço). O teste unitário cobre o contador; aqui prova-se que o
 * login recusa com 429 mesmo com a palavra-passe certa, que a conta vizinha não
 * fica trancada e que um sucesso repõe a contagem da conta.
 *
 * O limite por endereço (30) não é exercido aqui, e as falhas deste ficheiro contam
 * todas para o mesmo IP de teste: o total fica abaixo de 30 de propósito. Por isso
 * a conta trancada é partilhada pelos dois primeiros testes, em vez de haver duas.
 */
let t: TestApp;
let victim: Session;
const PASSWORD = 'senha-fake-123';
const WRONG = 'senha-fake-errada-999999';

beforeAll(async () => {
  // O arranque lê as falhas recentes da base: limpa-as antes de a app subir.
  const { prisma } = connect();
  await prisma.credentialFailure.deleteMany();
  await prisma.$disconnect();

  t = await startApp();
  await openRegistration(t.prisma);
});

afterAll(async () => {
  await t?.prisma.credentialFailure.deleteMany();
  await t?.close();
});

const login = (email: string, password: string) => t.http().post('/api/v1/auth/login').send({ email, password });

async function failWith(email: string, times: number) {
  for (let i = 0; i < times; i += 1) await login(email, WRONG).expect(401);
}

describe('limite de tentativas no login', () => {
  it('após 8 falhas, a palavra-passe certa é recusada com 429 e sem criar sessão', async () => {
    // O registo faz login automático, e esse login já conta uma tentativa para a vítima.
    // O login bem-sucedido do registo limpa essa contagem; sem isso, este teste bloqueia
    // uma tentativa mais cedo (é também o que a reposição de contagem garante).
    victim = await signUp(t, 'Lockout Alvo');
    await failWith(victim.email, 8);

    const res = await login(victim.email, PASSWORD).expect(429);

    expect(res.body.messageCode).toBe('AUTH_TOO_MANY_FAILED_ATTEMPTS');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('o bloqueio de uma conta não tranca a conta vizinha do mesmo endereço', async () => {
    // Depende do teste anterior: a conta «victim» já está trancada.
    const neighbour = await signUp(t, 'Lockout Vizinha Livre');
    await login(victim.email, PASSWORD).expect(429);

    await login(neighbour.email, PASSWORD).expect(200);
  });

  it('um login certo repõe a contagem da conta: 7 falhas, um sucesso e 7 falhas novas não bloqueiam', async () => {
    const account = await signUp(t, 'Lockout Reposta');
    await failWith(account.email, 7);
    await login(account.email, PASSWORD).expect(200);

    // Sem a reposição, as 7 falhas anteriores somadas a estas 7 atingiriam 8.
    await failWith(account.email, 7);
    await login(account.email, PASSWORD).expect(200);
  });
});
