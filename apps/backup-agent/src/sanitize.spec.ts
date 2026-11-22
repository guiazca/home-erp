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
  it('não estraga texto normal', () => {
    expect(s('[backup] concluído: home-erp-20261122T030000Z')).toBe('[backup] concluído: home-erp-20261122T030000Z');
  });
});
