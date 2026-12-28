import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { gmailErrorStatus, parseGmailCallbackQuery } from './mail-gmail.controller';

describe('parseGmailCallbackQuery (ADR-0055, point 3)', () => {
  it('reads the code and state of the provider redirect', () => {
    expect(parseGmailCallbackQuery({ code: 'codigo', state: 'estado' })).toEqual({ code: 'codigo', state: 'estado' });
  });

  it.each([{}, { code: 'codigo' }, { state: 'estado' }, { code: '', state: 'estado' }, { code: ['a', 'b'], state: 'x' }])(
    'refuses a missing or repeated parameter: %o',
    (query) => {
      expect(() => parseGmailCallbackQuery(query)).toThrow(BadRequestException);
    },
  );
});

describe('gmailErrorStatus', () => {
  it.each([
    ['MAIL_ACCOUNT_NOT_FOUND', 404],
    ['MAIL_ACCOUNT_FORBIDDEN', 403],
    ['MAIL_OAUTH_STATE_INVALID', 400],
    ['MAIL_OAUTH_EXCHANGE_FAILED', 502],
  ])('maps %s to %i', (code, status) => {
    expect(gmailErrorStatus(code)).toBe(status);
  });
});
