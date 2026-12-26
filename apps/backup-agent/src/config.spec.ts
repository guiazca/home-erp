import { describe, expect, it } from 'vitest';
import { loadConfig, parseDestinations } from './config';

describe('parseDestinations', () => {
  it('aceita ids e caminhos absolutos normalizados', () => {
    expect(parseDestinations('default=/backups/default,usb=/backups/usb')).toEqual([
      { id: 'default', path: '/backups/default' },
      { id: 'usb', path: '/backups/usb' },
    ]);
  });

  it.each([
    ['', 'em falta'],
    ['default=relativo/caminho', 'caminho'],
    ['default=/backups/../etc', 'caminho'],
    ['default=/', 'caminho'],
    ['default=/a//b', 'caminho'],
    ['Default=/backups/x', 'Identificador'],
    ['=/backups/x', 'inválido'],
    ['semigual', 'inválido'],
    ['a=/x,a=/y', 'repetido'],
  ])('recusa %j', (raw, why) => {
    expect(() => parseDestinations(raw)).toThrow(new RegExp(why, 'i'));
  });
});

describe('loadConfig', () => {
  it('a missing drain timeout uses the default', () => {
    const cfg = loadConfig({
      BACKUP_AGENT_TOKEN: 'x'.repeat(32),
      BACKUP_DESTINATIONS: 'default=/b',
      POSTGRES_USER: 'u',
      POSTGRES_PASSWORD: 'dummy',
      POSTGRES_DB: 'd',
    });
    expect(cfg.drainTimeoutMs).toBe(60_000);
  });

  it.each(['abc', '0', '-1', 'Infinity'])(
    'an invalid drain timeout of %j is refused, not silently replaced (senior review L5-13)',
    (raw) => {
      expect(() =>
        loadConfig({
          BACKUP_AGENT_TOKEN: 'x'.repeat(32),
          BACKUP_DESTINATIONS: 'default=/b',
          POSTGRES_USER: 'u',
          POSTGRES_PASSWORD: 'dummy',
          POSTGRES_DB: 'd',
          MAINTENANCE_DRAIN_TIMEOUT_MS: raw,
        }),
      ).toThrow('MAINTENANCE_DRAIN_TIMEOUT_MS');
    },
  );

  const base = {
    BACKUP_AGENT_TOKEN: 'x'.repeat(32),
    BACKUP_DESTINATIONS: 'default=/backups/default',
    POSTGRES_USER: 'u',
    POSTGRES_PASSWORD: 'p',
    POSTGRES_DB: 'd',
  };
  it('carrega com os mínimos', () => {
    expect(loadConfig(base).pg.database).toBe('d');
  });
  it.each([
    ['BACKUP_AGENT_PORT', 'x'],
    ['MAINTENANCE_SETTLE_MS', 'abc'],
    ['MAINTENANCE_SETTLE_MS', '-5'],
  ])('recusa %s = %j (valor que não é um número válido)', (name, raw) => {
    expect(() => loadConfig({ ...base, [name]: raw })).toThrow(new RegExp(name));
  });
  it('recusa token curto ou em falta', () => {
    expect(() => loadConfig({ ...base, BACKUP_AGENT_TOKEN: 'curto' })).toThrow(/TOKEN/);
    expect(() => loadConfig({ ...base, BACKUP_AGENT_TOKEN: undefined })).toThrow(/TOKEN/);
  });
  it('recusa credenciais da base em falta', () => {
    expect(() => loadConfig({ ...base, POSTGRES_PASSWORD: undefined })).toThrow(/POSTGRES_PASSWORD/);
  });
});
