import { describe, expect, it } from 'vitest';
import { textOrCode } from './error-catalog';

/**
 * ADR-0036: these texts moved from auth.service.ts, invites.service.ts and
 * password.service.ts to packages/i18n. Each expectation is the original text,
 * written by hand, so the wording cannot drift without this test failing.
 * The values are fictitious: no token or recovery link appears here.
 */
describe('entry and recovery texts moved to the catalog keep their pt-PT wording', () => {
  it('registration refusals: closed and lost database', () => {
    expect(textOrCode('AUTH_REGISTRATION_CLOSED')).toBe(
      'O registo de novos utilizadores está fechado. Peça ao administrador da instância.',
    );
    expect(textOrCode('AUTH_REGISTRATION_DATABASE_LOST')).toBe(
      'O registo está bloqueado: esta instalação já tinha dados e a base de dados está vazia. É preciso recuperá-la no servidor.',
    );
  });

  it('invitations: invalid invitation and a person who already has or had access', () => {
    expect(textOrCode('AUTH_INVITE_INVALID')).toBe('Este convite não é válido. Peça um novo a quem o convidou.');
    expect(textOrCode('AUTH_PERSON_ALREADY_HAS_ACCESS')).toBe('Essa pessoa já tem acesso à aplicação.');
    expect(textOrCode('AUTH_PERSON_ACCESS_REVOKED_RESTORE')).toBe(
      'O acesso dessa pessoa foi retirado: restaure-o em vez de a convidar de novo.',
    );
  });

  it('recovery: invalid link and an account that belongs to another household', () => {
    expect(textOrCode('AUTH_RECOVERY_LINK_INVALID')).toBe(
      'Ligação de recuperação inválida, já usada ou expirada. Peça uma nova.',
    );
    expect(textOrCode('AUTH_RECOVERY_ACCOUNT_SHARED')).toBe(
      'Esta conta também pertence a outro agregado. A recuperação tem de ser feita pelo comando no servidor.',
    );
  });
});
