/** Idioma da instalação (ADR-0048) contra PostgreSQL real. Dados sintéticos apenas. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { connect } from './helpers';
import { refusalOf } from './refusal-text';
import { AuthService } from '../../src/platform/auth/auth.service';
import { InvitesService } from '../../src/platform/auth/invites.service';
import { PasswordService } from '../../src/platform/auth/password.service';
import { MembersService } from '../../src/platform/auth/members.service';
import { CredentialThrottle } from '../../src/platform/auth/credential-throttle';
import { InstanceService } from '../../src/platform/instance/instance.service';
import { activeLocale, setActiveLocale } from '../../src/shared/error-catalog';
import { newId } from '../../src/shared/id';

const { prisma } = connect();
vi.stubEnv('SESSION_SECRET', 'dummy-session-secret-for-integration-tests-0000');
const instance = new InstanceService(prisma);

function services() {
  const throttle = new CredentialThrottle();
  const invites = new InvitesService(prisma, instance, throttle);
  return {
    invites,
    auth: new AuthService(prisma, instance, invites, throttle),
    members: new MembersService(prisma, instance),
    passwords: new PasswordService(prisma, instance, throttle),
  };
}
const { invites, auth } = services();

const PASSWORD = 'dummy-palavra-passe-de-teste';
const email = (label: string) => `${label}-${newId().slice(-12)}@exemplo.local`;
let admin: { userId: string; householdId: string };
let previousLanguage: string;

beforeAll(async () => {
  await prisma.$connect();
  previousLanguage = (await instance.settings()).language;
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: true } });
  admin = await auth.register({ email: email('adm'), password: PASSWORD, displayName: 'Pessoa Admin' });
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: admin.userId, registrationOpen: false } });
});

afterAll(async () => {
  await prisma.instanceSettings.update({
    where: { id: 1 },
    data: { registrationOpen: true, adminUserId: null, language: previousLanguage },
  });
  setActiveLocale(previousLanguage);
  await prisma.$disconnect();
});

/** Invites a member into the administrator's household and returns their identity. */
async function member() {
  const s = services();
  const { token } = await s.invites.create(admin, { role: 'MEMBER' });
  const { userId } = await s.auth.register({
    email: email('membro'),
    password: PASSWORD,
    displayName: `Membro ${newId().slice(-8)}`,
    inviteToken: token,
  });
  return { userId, householdId: admin.householdId };
}

describe('idioma da instalação', () => {
  it('o administrador lê e altera o idioma; a instalação passa a servi-lo', async () => {
    const view = await instance.setLanguage(admin, 'pt-PT');

    expect(view.language).toBe('pt-PT');
    expect(view.supportedLanguages).toEqual(['pt-PT', 'pt-BR', 'en', 'es', 'pl']);
    expect((await instance.settings()).language).toBe('pt-PT');
    expect(activeLocale()).toBe('pt-PT');
  });

  it('recusa um idioma sem catálogo completo', async () => {
    const text = await refusalOf(instance.setLanguage(admin, 'en-GB'));
    expect(text).toBe('Este idioma ainda não tem catálogo completo nesta instalação.');
  });

  it('um membro não altera o idioma: a recusa é do servidor, e nada muda', async () => {
    const guest = await member();
    const before = (await instance.settings()).language;

    const text = await refusalOf(instance.setLanguage(guest, 'pt-PT'));

    expect(text).toBe('Apenas o administrador da instância pode alterar o idioma da instalação.');
    expect((await instance.settings()).language).toBe(before);
  });

  it('o estado público expõe o idioma e os idiomas possíveis, sem dados de utilizadores', async () => {
    const state = await instance.publicState();

    expect(state.language).toBe('pt-PT');
    expect(state.supportedLanguages).toEqual(['pt-PT', 'pt-BR', 'en', 'es', 'pl']);
    expect(state.firstAccess).toBe(false);
    expect(Object.keys(state).sort()).toEqual(['firstAccess', 'language', 'registrationOpen', 'supportedLanguages']);
  });

  it('um cadastro que não é o primeiro acesso não pode escolher o idioma', async () => {
    // Abre o cadastro só para este teste: com ele fechado, a recusa seria outra (REGISTRATION_CLOSED).
    await prisma.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: true } });
    try {
      const text = await refusalOf(
        auth.register({ email: email('novo'), password: PASSWORD, displayName: 'Pessoa Nova', language: 'pt-PT' }),
      );
      expect(text).toBe('O idioma da instalação só se escolhe no primeiro acesso. Para o alterar, use Configurações → Utilizadores.');
    } finally {
      await prisma.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: false } });
    }
  });
});
