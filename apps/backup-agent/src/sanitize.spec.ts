import { describe, expect, it } from 'vitest';
import { makeSanitizer } from './sanitize';

describe('makeSanitizer', () => {
  const s = makeSanitizer(['s3cr3t-password', 'tok-tok-tok-tok']);
  it('esconde segredos conhecidos', () => {
    expect(s('erro com s3cr3t-password no meio')).toBe('erro com *** no meio');
  });
  it('esconde credenciais em URLs, PGPASSWORD e Bearer', () => {
    expect(s('postgresql://homeerp:abc123@postgres:5432/db')).toBe('postgresql://***:***@postgres:5432/db');
    expect(s('PGPASSWORD=abc123 pg_dump')).toBe('PGPASSWORD=*** pg_dump');
    expect(s('Authorization: Bearer abc.def-123')).toBe('Authorization: Bearer ***');
  });
  it('esconde segredos curtos: um valor de um caractere também não sai em texto (senior review 02 L6-09)', () => {
    const short = makeSanitizer(['x']);
    expect(short('senha x no log')).toBe('senha *** no log');
  });
  it('esconde palavras-passe e tokens em JSON e YAML, com ou sem aspas (L6-09)', () => {
    expect(s('{"password": "abc123", "user": "ana"}')).toBe('{"password": "***", "user": "ana"}');
    expect(s("password: 'abc123'")).toBe("password: '***'");
    expect(s('PGPASSWORD: abc123')).toBe('PGPASSWORD: ***');
    expect(s('{"token":"tok9"}')).toBe('{"token":"***"}');
  });
  it('não estraga texto normal', () => {
    expect(s('[backup] concluído: home-erp-20261122T030000Z')).toBe('[backup] concluído: home-erp-20261122T030000Z');
  });
});
