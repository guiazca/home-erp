import { describe, expect, it } from 'vitest';
import { compareVersions, evaluateCompat, type CompatInput } from './compat';

const M = ['20261101_a', '20261102_b', '20261103_c'];
const base = (over: Partial<CompatInput> = {}): CompatInput => ({
  backupMigrations: M, backupUnfinished: 0, liveMigrations: M,
  metadata: { migrations: M, appVersion: '0.2.0' }, currentVersion: '0.2.0', ack: new Set(), ...over,
});
const codes = (i: CompatInput) => evaluateCompat(i).reasons.map((r) => r.code);

describe('evaluateCompat', () => {
  it('restauro compatível: mesmo esquema, metadados coerentes, mesma versão', () => {
    expect(evaluateCompat(base())).toEqual({ status: 'compatible', reasons: [] });
  });

  it('versão da aplicação mais antiga com o mesmo esquema é compatível (a versão não decide)', () => {
    expect(evaluateCompat(base({ metadata: { migrations: M, appVersion: '0.1.0' } })).status).toBe('compatible');
  });

  it('backup de uma versão MAIS RECENTE com esquema mais recente: bloqueado, não reconhecível', () => {
    const r = evaluateCompat(base({ backupMigrations: [...M, '20261104_d'], metadata: { migrations: [...M, '20261104_d'], appVersion: '0.3.0' }, ack: new Set(['newer-version', 'legacy', 'older-schema']) }));
    expect(r.status).toBe('blocked');
    expect(codes(base({ backupMigrations: [...M, 'x'], metadata: { migrations: [...M, 'x'], appVersion: '0.3.0' } }))).toEqual(['newer-schema']);
  });

  it('versão mais recente com o mesmo esquema exige reconhecimento explícito', () => {
    const i = base({ metadata: { migrations: M, appVersion: '0.3.0' } });
    expect(evaluateCompat(i)).toMatchObject({ status: 'blocked', reasons: [{ code: 'newer-version', ackCode: 'newer-version', acknowledged: false }] });
    expect(evaluateCompat({ ...i, ack: new Set(['newer-version']) }).status).toBe('compatible');
  });

  it('backup antigo sem metadados: exige «legacy», mesmo com esquema igual', () => {
    const i = base({ metadata: null });
    expect(codes(i)).toEqual(['legacy']);
    expect(evaluateCompat(i).status).toBe('blocked');
    expect(evaluateCompat({ ...i, ack: new Set(['legacy']) }).status).toBe('compatible');
  });

  it('backup antigo de esquema mais antigo: exige «legacy» E «older-schema» (este só pela recuperação no anfitrião)', () => {
    const i = base({ backupMigrations: M.slice(0, 2), metadata: null });
    expect(codes(i)).toEqual(['legacy', 'older-schema']);
    expect(evaluateCompat({ ...i, ack: new Set(['legacy']) }).status).toBe('blocked');
    expect(evaluateCompat({ ...i, ack: new Set(['legacy', 'older-schema']) }).status).toBe('compatible');
  });

  it('históricos divergentes: bloqueado, nenhum reconhecimento ajuda', () => {
    const i = base({ backupMigrations: ['20261101_a', '20261102_x'], metadata: null, ack: new Set(['legacy', 'older-schema', 'newer-version', 'empty-target']) });
    expect(evaluateCompat(i).status).toBe('blocked');
    expect(codes(i)).toContain('diverged');
  });

  it('metadados que discordam do dump: bloqueado (inconsistente ou adulterado)', () => {
    const i = base({ metadata: { migrations: M.slice(0, 2), appVersion: '0.2.0' } });
    expect(codes(i)).toEqual(['metadata-mismatch']);
    expect(evaluateCompat({ ...i, ack: new Set(['legacy']) }).status).toBe('blocked');
  });

  it('migrations falhadas ou backup sem migrations: bloqueado', () => {
    expect(codes(base({ backupUnfinished: 1 }))).toContain('unfinished-migrations');
    expect(codes(base({ backupMigrations: [], metadata: null }))).toContain('unknown-schema');
  });

  it('destino sem tabela de migrations: exige «empty-target»', () => {
    const i = base({ liveMigrations: null });
    expect(codes(i)).toEqual(['empty-target']);
    expect(evaluateCompat({ ...i, ack: new Set(['empty-target']) }).status).toBe('compatible');
  });
});

describe('compareVersions', () => {
  it('compara numericamente e devolve null quando não é semver', () => {
    expect(compareVersions('0.10.0', '0.9.5')).toBeGreaterThan(0);
    expect(compareVersions('0.2.0', '0.2.0')).toBe(0);
    expect(compareVersions('unknown', '0.2.0')).toBeNull();
    expect(compareVersions(null, '0.2.0')).toBeNull();
  });
});
