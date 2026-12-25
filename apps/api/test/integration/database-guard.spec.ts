import { describe, expect, it } from 'vitest';
import { assertDisposableDatabaseUrl } from './database-guard';

const ok = 'postgresql://127.0.0.1:5447/homeerp_it?schema=public';

describe('guarda da base de testes de integração', () => {
  it('aceita uma base local terminada em _it', () => {
    expect(assertDisposableDatabaseUrl(ok)).toBe(ok);
    expect(assertDisposableDatabaseUrl('postgres://localhost:5432/homeerp_it')).toBeDefined();
    expect(assertDisposableDatabaseUrl('postgresql://[::1]:5432/homeerp_it')).toBeDefined();
  });

  it('recusa um anfitrião remoto, mesmo com o nome de teste (regressão: a auditoria mostrou que passava)', () => {
    expect(() => assertDisposableDatabaseUrl('postgresql://db.example.com:5432/homeerp_it')).toThrow(/loopback/);
  });

  it('recusa um endereço de rede local, mesmo com o nome de teste', () => {
    expect(() => assertDisposableDatabaseUrl('postgresql://192.168.1.50:5432/homeerp_it')).toThrow(/loopback/);
  });

  it('recusa a base de desenvolvimento e qualquer nome que não acabe em _it', () => {
    expect(() => assertDisposableDatabaseUrl('postgresql://127.0.0.1:5434/homeerp')).toThrow(/_it/);
    expect(() => assertDisposableDatabaseUrl('postgresql://127.0.0.1:5434/homeerp_it_prod')).toThrow(/_it/);
    expect(() => assertDisposableDatabaseUrl('postgresql://127.0.0.1:5434/homeerp?x=_it')).toThrow(/_it/);
  });

  it('recusa o protocolo errado e um URL inválido', () => {
    expect(() => assertDisposableDatabaseUrl('mysql://u:p@127.0.0.1:3306/homeerp_it')).toThrow(/postgresql/);
    expect(() => assertDisposableDatabaseUrl('isto não é um url')).toThrow(/válido/);
  });

  it('recusa a ausência de URL', () => {
    expect(() => assertDisposableDatabaseUrl(undefined)).toThrow(/TEST_DATABASE_URL/);
    expect(() => assertDisposableDatabaseUrl('')).toThrow(/TEST_DATABASE_URL/);
  });
  it('recusa um nome de base com percent-encoding malformado com a mensagem da guarda (senior review L04-20)', () => {
    expect(() => assertDisposableDatabaseUrl('postgresql://127.0.0.1/%E0_it')).toThrow('TEST_DATABASE_URL');
  });

  it('recusa parâmetros de query que o driver possa usar para mudar o anfitrião (senior review L4-06)', () => {
    expect(() => assertDisposableDatabaseUrl('postgresql://127.0.0.1/homeerp_it?host=servidor-remoto')).toThrow();
    expect(() => assertDisposableDatabaseUrl('postgresql://127.0.0.1/homeerp_it?hostaddr=10.0.0.5')).toThrow();
  });

  it('aceita o parâmetro schema documentado em INTEGRATION_TESTS.md', () => {
    expect(assertDisposableDatabaseUrl('postgresql://127.0.0.1/homeerp_it?schema=public')).toContain('homeerp_it');
  });
});
