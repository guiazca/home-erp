import { describe, expect, it, afterEach } from 'vitest';
import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { channelOf, loadBuildInfo } from './build-info';
import { SystemController } from './system.controller';
import { loadConfig } from '../config/env';

const sha = 'b'.repeat(40);
const digest = `sha256:${'c'.repeat(64)}`;

describe('channelOf', () => {
  it('deriva o canal do pré-lançamento', () => {
    expect(channelOf('0.3.0')).toBe('stable');
    expect(channelOf('0.3.0-beta.2')).toBe('beta');
    expect(channelOf('0.3.0-alpha.17')).toBe('development');
  });
  it('recusa versões fora do contrato', () => {
    for (const v of ['0.3', 'v0.3.0', '0.3.0-rc.1', '0.3.0-dev.1', '0.3.0+x', '']) {
      expect(() => channelOf(v), v).toThrow();
    }
  });
});

describe('loadBuildInfo', () => {
  it('usa os metadados gravados na imagem', () => {
    const info = loadBuildInfo(
      {
        HOME_ERP_BUILD_VERSION: '0.3.0',
        HOME_ERP_BUILD_COMMIT: sha,
        HOME_ERP_BUILD_NUMBER: '42',
        HOME_ERP_BUILD_DATE: '2026-12-01T10:00:00Z',
        HOME_ERP_IMAGE_DIGEST: digest,
      },
      () => '9.9.9',
    );
    expect(info).toEqual({
      schemaVersion: 1,
      product: 'home-erp',
      version: '0.3.0',
      channel: 'stable',
      commit: sha,
      build: { number: 42, date: '2026-12-01T10:00:00.000Z' },
      image: { digest },
    });
  });

  it('em desenvolvimento cai no package.json e deixa o resto a null, sem inventar', () => {
    const info = loadBuildInfo({}, () => '0.3.0-alpha.0');
    expect(info.version).toBe('0.3.0-alpha.0');
    expect(info.channel).toBe('development');
    expect(info.commit).toBeNull();
    expect(info.build).toEqual({ number: null, date: null });
    expect(info.image.digest).toBeNull();
  });

  it('ignora valores malformados em vez de os devolver', () => {
    const info = loadBuildInfo(
      { HOME_ERP_BUILD_COMMIT: 'abc', HOME_ERP_BUILD_NUMBER: 'x', HOME_ERP_BUILD_DATE: 'ontem', HOME_ERP_IMAGE_DIGEST: 'sha256:1' },
      () => '0.3.0',
    );
    expect(info.commit).toBeNull();
    expect(info.build).toEqual({ number: null, date: null });
    expect(info.image.digest).toBeNull();
  });

  it('falha se a versão não cumprir o contrato', () => {
    expect(() => loadBuildInfo({ HOME_ERP_BUILD_VERSION: 'latest' }, () => '0.3.0')).toThrow();
  });

  it('o package.json real cumpre o contrato', () => {
    expect(() => loadBuildInfo({})).not.toThrow();
  });
});

describe('SystemController.version', () => {
  const saved = process.env.SYSTEM_INFO_TOKEN;
  afterEach(() => {
    if (saved === undefined) delete process.env.SYSTEM_INFO_TOKEN;
    else process.env.SYSTEM_INFO_TOKEN = saved;
  });
  const token = 't'.repeat(40);

  it('sem token configurado o endpoint não existe', () => {
    delete process.env.SYSTEM_INFO_TOKEN;
    expect(() => new SystemController().version(`Bearer ${token}`)).toThrow(NotFoundException);
  });

  it('recusa pedidos sem token ou com token errado', () => {
    process.env.SYSTEM_INFO_TOKEN = token;
    const c = new SystemController();
    expect(() => c.version(undefined)).toThrow(UnauthorizedException);
    expect(() => c.version('Bearer errado')).toThrow(UnauthorizedException);
    expect(() => c.version(token)).toThrow(UnauthorizedException); // sem esquema Bearer
    expect(() => c.version(`Basic ${token}`)).toThrow(UnauthorizedException);
    expect(() => c.version(`Bearer ${token}x`)).toThrow(UnauthorizedException);
  });

  it('devolve a identidade com o token correto', () => {
    process.env.SYSTEM_INFO_TOKEN = token;
    const out = new SystemController().version(`Bearer ${token}`);
    expect(out.product).toBe('home-erp');
    expect(out.schemaVersion).toBe(1);
    expect(['stable', 'beta', 'development']).toContain(out.channel);
  });
});

describe('loadConfig SYSTEM_INFO_TOKEN', () => {
  const keys = ['SESSION_SECRET', 'DATABASE_URL', 'SYSTEM_INFO_TOKEN'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  afterEach(() => {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });
  it('recusa um token curto e aceita a ausência', () => {
    process.env.SESSION_SECRET = 'x'.repeat(40);
    process.env.DATABASE_URL = 'postgresql://u:p@h:5432/d';
    process.env.SYSTEM_INFO_TOKEN = 'curto';
    expect(() => loadConfig()).toThrow(/SYSTEM_INFO_TOKEN/);
    delete process.env.SYSTEM_INFO_TOKEN;
    expect(() => loadConfig()).not.toThrow();
  });
});
