import { describe, expect, it } from 'vitest';
import { parseGmailCallbackQuery } from './mail-gmail.controller';
import { mailErrorStatus } from './mail-http';

describe('parseGmailCallbackQuery (ADR-0055, point 3)', () => {
  it('reads the code and state of the provider redirect', () => {
    expect(parseGmailCallbackQuery({ code: 'codigo', state: 'estado' })).toEqual({ code: 'codigo', state: 'estado' });
  });

  it.each([{}, { code: 'codigo' }, { state: 'estado' }, { code: '', state: 'estado' }, { code: ['a', 'b'], state: 'x' }])(
    'takes a missing or repeated parameter as an authorization to start again: %o',
    (query) => {
      expect(parseGmailCallbackQuery(query)).toBe('expirado');
    },
  );

  it('tells a consent the person refused from any other error of Google', () => {
    expect(parseGmailCallbackQuery({ error: 'access_denied', state: 'estado' })).toBe('cancelado');
    expect(parseGmailCallbackQuery({ error: 'server_error', state: 'estado' })).toBe('falhou');
  });
});

describe('mailErrorStatus', () => {
  it.each([
    ['MAIL_ACCOUNT_NOT_FOUND', 404],
    ['MAIL_ACCOUNT_FORBIDDEN', 403],
    ['MAIL_OAUTH_STATE_INVALID', 400],
    ['MAIL_OAUTH_EXCHANGE_FAILED', 502],
  ])('maps %s to %i', (code, status) => {
    expect(mailErrorStatus(code)).toBe(status);
  });
});
