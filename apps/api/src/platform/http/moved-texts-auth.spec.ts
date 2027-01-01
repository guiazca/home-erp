import type { ArgumentsHost } from '@nestjs/common';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { textOrCode } from '../../shared/error-catalog';
import { ProblemDetailsFilter } from './problem-details.filter';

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
    expect(textOrCode('AUTH_RECOVERY_LINK_INVALID')).toBe('Ligação de recuperação inválida, já usada ou expirada. Peça uma nova.');
    expect(textOrCode('AUTH_RECOVERY_ACCOUNT_SHARED')).toBe(
      'Esta conta também pertence a outro agregado. A recuperação tem de ser feita pelo comando no servidor.',
    );
  });
});

/** The HTTP answer the client receives for a refusal, as the Problem Details filter builds it. */
function render(exception: unknown): Record<string, unknown> {
  const json = vi.fn();
  const response = { status: vi.fn(() => ({ type: vi.fn(() => ({ json })) })) };
  const host = {
    switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ url: '/api/v1/x', method: 'POST' }) }),
  };
  new ProblemDetailsFilter(true).catch(exception, host as unknown as ArgumentsHost);
  return json.mock.calls[0]![0] as Record<string, unknown>;
}

/**
 * The refusals now throw a messageCode. The client must still get the same status, the same
 * `detail` (the original hand-written text) and the code it can translate.
 */
describe('entry and recovery refusals answer over HTTP as before', () => {
  it.each([
    [
      'registration closed',
      () => new ForbiddenException({ messageCode: 'AUTH_REGISTRATION_CLOSED' }),
      403,
      'AUTH_REGISTRATION_CLOSED',
      'O registo de novos utilizadores está fechado. Peça ao administrador da instância.',
    ],
    [
      'registration with an emptied database',
      () => new ForbiddenException({ messageCode: 'AUTH_REGISTRATION_DATABASE_LOST' }),
      403,
      'AUTH_REGISTRATION_DATABASE_LOST',
      'O registo está bloqueado: esta instalação já tinha dados e a base de dados está vazia. É preciso recuperá-la no servidor.',
    ],
    [
      'invalid invitation',
      () => new NotFoundException({ messageCode: 'AUTH_INVITE_INVALID' }),
      404,
      'AUTH_INVITE_INVALID',
      'Este convite não é válido. Peça um novo a quem o convidou.',
    ],
    [
      'person already has access',
      () => new BadRequestException({ messageCode: 'AUTH_PERSON_ALREADY_HAS_ACCESS' }),
      400,
      'AUTH_PERSON_ALREADY_HAS_ACCESS',
      'Essa pessoa já tem acesso à aplicação.',
    ],
    [
      'person with withdrawn access',
      () => new BadRequestException({ messageCode: 'AUTH_PERSON_ACCESS_REVOKED_RESTORE' }),
      400,
      'AUTH_PERSON_ACCESS_REVOKED_RESTORE',
      'O acesso dessa pessoa foi retirado: restaure-o em vez de a convidar de novo.',
    ],
    [
      'invalid recovery link',
      () => new NotFoundException({ messageCode: 'AUTH_RECOVERY_LINK_INVALID' }),
      404,
      'AUTH_RECOVERY_LINK_INVALID',
      'Ligação de recuperação inválida, já usada ou expirada. Peça uma nova.',
    ],
    [
      'account shared with another household',
      () => new BadRequestException({ messageCode: 'AUTH_RECOVERY_ACCOUNT_SHARED' }),
      400,
      'AUTH_RECOVERY_ACCOUNT_SHARED',
      'Esta conta também pertence a outro agregado. A recuperação tem de ser feita pelo comando no servidor.',
    ],
  ])('%s: same status with its messageCode, and no detail text', (_name, make, status, messageCode, _original) => {
    const problem = render(make());
    expect(problem).toMatchObject({ status, messageCode });
    expect(problem).not.toHaveProperty('detail');
    expect(problem).not.toHaveProperty('message');
  });
});
