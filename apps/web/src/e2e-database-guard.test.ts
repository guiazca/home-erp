import { describe, expect, it } from 'vitest';
import { assertDisposableDatabase } from '../e2e/screens/database-guard';

const OK_ENV = { HOME_ERP_CONFIRM_DISPOSABLE_DB: '1' };
const url = (name: string, host = 'localhost') => `postgresql://user:segredo-sintetico@${host}:5432/${name}?schema=public`;

describe('assertDisposableDatabase', () => {
  it('accepts a local database with a disposable name and the owner confirmation', () => {
    expect(() => assertDisposableDatabase(url('home_erp_dev'), OK_ENV)).not.toThrow();
    expect(() => assertDisposableDatabase(url('home_erp_e2e', '127.0.0.1'), OK_ENV)).not.toThrow();
  });

  it('refuses a name that is not disposable, even on this machine', () => {
    expect(() => assertDisposableDatabase(url('home_erp'), OK_ENV)).toThrow(/não termina em _dev/);
  });

  it('refuses a remote host even when the name is disposable (tunnel case)', () => {
    expect(() => assertDisposableDatabase(url('home_erp_dev', 'db.example.com'), OK_ENV)).toThrow(/nesta máquina/);
  });

  it('refuses without the owner confirmation', () => {
    expect(() => assertDisposableDatabase(url('home_erp_dev'), {})).toThrow(/HOME_ERP_CONFIRM_DISPOSABLE_DB=1/);
  });

  it('refuses production and never repeats the URL in the error', () => {
    let message = '';
    try {
      assertDisposableDatabase(url('home_erp_dev'), { ...OK_ENV, NODE_ENV: 'production' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/produção/);
    expect(message).not.toContain('segredo-sintetico');
  });
});
