import { describe, expect, it } from 'vitest';
import { compareVersions, evaluateCompat, unusedAcks, type CompatInput } from './compat';

const M = ['20261101_a', '20261102_b', '20261103_c'];
const base = (over: Partial<CompatInput> = {}): CompatInput => ({
  backupMigrations: M,
  backupUnfinished: 0,
  liveMigrations: M,
  metadata: { migrations: M, appVersion: '0.2.0' },
  currentVersion: '0.2.0',
  ack: new Set(),
  ...over,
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
    const r = evaluateCompat(
      base({
        backupMigrations: [...M, '20261104_d'],
        metadata: { migrations: [...M, '20261104_d'], appVersion: '0.3.0' },
        ack: new Set(['newer-version', 'legacy', 'older-schema']),
      }),
    );
    expect(r.status).toBe('blocked');
    expect(codes(base({ backupMigrations: [...M, 'x'], metadata: { migrations: [...M, 'x'], appVersion: '0.3.0' } }))).toEqual([
      'newer-schema',
    ]);
  });

  it('versão mais recente com o mesmo esquema exige reconhecimento explícito', () => {
    const i = base({ metadata: { migrations: M, appVersion: '0.3.0' } });
    expect(evaluateCompat(i)).toMatchObject({
      status: 'blocked',
      reasons: [{ code: 'newer-version', ackCode: 'newer-version', acknowledged: false }],
    });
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
    const i = base({
      backupMigrations: ['20261101_a', '20261102_x'],
      metadata: null,
      ack: new Set(['legacy', 'older-schema', 'newer-version', 'empty-target']),
    });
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
  // Ordem de precedência do semver.org (§11), como lista de referência independente do código.
  it('ordena os pré-lançamentos como o semver.org define, incluindo identificadores numéricos', () => {
    const ordered = [
      '1.0.0-alpha',
      '1.0.0-alpha.1',
      '1.0.0-alpha.beta',
      '1.0.0-beta',
      '1.0.0-beta.2',
      '1.0.0-beta.11',
      '1.0.0-rc.1',
      '1.0.0',
    ];
    for (let i = 0; i < ordered.length - 1; i++) {
      expect(compareVersions(ordered[i]!, ordered[i + 1]!)).toBeLessThan(0);
      expect(compareVersions(ordered[i + 1]!, ordered[i]!)).toBeGreaterThan(0);
    }
    expect(compareVersions('1.0.0+build.9', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.0', 'não-é-semver')).toBeNull();
  });
  it('compara numericamente e devolve null quando não é semver', () => {
    expect(compareVersions('0.10.0', '0.9.5')).toBeGreaterThan(0);
    expect(compareVersions('0.2.0', '0.2.0')).toBe(0);
    expect(compareVersions('unknown', '0.2.0')).toBeNull();
    expect(compareVersions(null, '0.2.0')).toBeNull();
  });

  // BKP-017: the pre-release was ignored, so 0.4.0 and 0.4.0-alpha.0 looked equal.
  it('a versão estável é mais recente do que o pré-lançamento com o mesmo número', () => {
    expect(compareVersions('0.4.0', '0.4.0-alpha.0')).toBeGreaterThan(0);
    expect(compareVersions('0.4.0-alpha.0', '0.4.0')).toBeLessThan(0);
  });

  it('compara pré-lançamentos pela precedência semver 2.0.0', () => {
    expect(compareVersions('0.4.0-alpha.1', '0.4.0-alpha.0')).toBeGreaterThan(0);
    expect(compareVersions('0.4.0-alpha.10', '0.4.0-alpha.2')).toBeGreaterThan(0);
    expect(compareVersions('0.4.0-beta.1', '0.4.0-alpha.9')).toBeGreaterThan(0);
    expect(compareVersions('0.4.0-alpha.0', '0.4.0-alpha.0')).toBe(0);
  });

  it('ignora o metadado de build, como o semver', () => {
    expect(compareVersions('0.4.0+abc', '0.4.0')).toBe(0);
  });

  // BKP-017: the regex had no end anchor, so «9.9.9lixo» was read as 9.9.9.
  it('valores que não são semver 2.0.0 devolvem null, mesmo que comecem por um', () => {
    for (const v of ['9.9.9lixo', '1.2.3abc', '0.4.0-', '01.2.3', 'stable', 'latest', '']) {
      expect(compareVersions(v, '0.2.0')).toBeNull();
      expect(compareVersions('0.2.0', v)).toBeNull();
    }
  });

  // Owner decision (BKP-017): a version that is not SemVer demands an explicit acknowledgement.
  it('versão que não é SemVer exige reconhecimento «unverified-version» (decisão do proprietário)', () => {
    const i = base({ metadata: { migrations: M, appVersion: 'stable' }, currentVersion: '0.4.0-alpha.0' });
    expect(evaluateCompat(i)).toMatchObject({
      status: 'blocked',
      reasons: [{ code: 'version-unverified', ackCode: 'unverified-version', acknowledged: false }],
    });
    expect(evaluateCompat({ ...i, ack: new Set(['unverified-version']) }).status).toBe('compatible');
  });

  it('instalação com versão que não é SemVer também exige o reconhecimento', () => {
    expect(codes(base({ metadata: { migrations: M, appVersion: '0.3.0' }, currentVersion: 'unknown' }))).toEqual(['version-unverified']);
  });

  it('backup sem versão registada exige o reconhecimento', () => {
    expect(codes(base({ metadata: { migrations: M, appVersion: null }, currentVersion: '0.4.0' }))).toEqual(['version-unverified']);
  });

  it('o reconhecimento de versão não contorna as outras verificações', () => {
    const ack = new Set(['unverified-version']);
    const v = { appVersion: 'stable' };
    expect(evaluateCompat(base({ metadata: { migrations: M.slice(0, 2), ...v }, currentVersion: '0.4.0', ack })).status).toBe('blocked');
    expect(
      evaluateCompat(base({ backupMigrations: [...M, 'x'], metadata: { migrations: [...M, 'x'], ...v }, currentVersion: '0.4.0', ack }))
        .status,
    ).toBe('blocked');
    expect(evaluateCompat(base({ backupUnfinished: 1, metadata: { migrations: M, ...v }, currentVersion: '0.4.0', ack })).status).toBe(
      'blocked',
    );
    expect(
      evaluateCompat(base({ backupMigrations: M.slice(0, 2), metadata: { migrations: M.slice(0, 2), ...v }, currentVersion: '0.4.0', ack }))
        .status,
    ).toBe('blocked');
  });

  it('versão SemVer válida mantém o comportamento: sem reconhecimento de versão quando não é mais recente', () => {
    expect(evaluateCompat(base({ metadata: { migrations: M, appVersion: '0.3.0' }, currentVersion: '0.4.0' })).status).toBe('compatible');
  });
});

describe('evaluateCompat e pré-lançamentos (BKP-017)', () => {
  it('backup de uma versão estável numa instalação em pré-lançamento exige «newer-version»', () => {
    const i = base({ metadata: { migrations: M, appVersion: '0.4.0' }, currentVersion: '0.4.0-alpha.0' });
    expect(evaluateCompat(i)).toMatchObject({ status: 'blocked', reasons: [{ code: 'newer-version', acknowledged: false }] });
    expect(evaluateCompat({ ...i, ack: new Set(['newer-version']) }).status).toBe('compatible');
  });

  it('backup de um pré-lançamento anterior não exige reconhecimento', () => {
    expect(evaluateCompat(base({ metadata: { migrations: M, appVersion: '0.4.0-alpha.0' }, currentVersion: '0.4.0' })).status).toBe(
      'compatible',
    );
  });

  it('o reconhecimento não contorna metadados que discordam do dump', () => {
    const i = base({
      metadata: { migrations: M.slice(0, 2), appVersion: '0.4.0' },
      currentVersion: '0.4.0-alpha.0',
      ack: new Set(['newer-version']),
    });
    const r = evaluateCompat(i);
    expect(r.status).toBe('blocked');
    expect(r.reasons.map((x) => x.code)).toContain('metadata-mismatch');
  });
});

describe('unusedAcks', () => {
  it('um reconhecimento que nenhum motivo pede é devolvido, para o registo dizer que foi ignorado', () => {
    const i = base({ ack: new Set(['newer-version']) });
    expect(unusedAcks(evaluateCompat(i), i.ack)).toEqual(['newer-version']);
  });

  it('o reconhecimento de versão não SemVer é ignorado quando nenhum motivo o pede', () => {
    const i = base({ ack: new Set(['unverified-version']) });
    expect(unusedAcks(evaluateCompat(i), i.ack)).toEqual(['unverified-version']);
  });

  it('um reconhecimento usado não é devolvido', () => {
    const i = base({ metadata: { migrations: M, appVersion: '0.3.0' }, ack: new Set(['newer-version']) });
    expect(unusedAcks(evaluateCompat(i), i.ack)).toEqual([]);
  });
});
