import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LOCALE,
  activeLocale,
  setActiveLocale,
  textOrCode,
  textOrCodeIn,
  useLocaleRegistryForTesting,
  type LocaleRegistry,
} from '../../src/shared/error-catalog';
import { loadConfig } from '../../src/platform/config/env';

const CODE = 'INSTANCE_ADMIN_ONLY_LANGUAGE';
const PT = 'Apenas o administrador da instância pode alterar o idioma da instalação.';

/** Two in-memory catalogs: the test may tell them apart, the production files only have pt-PT. */
function twoLocales(): LocaleRegistry {
  const catalogs: Record<string, Record<string, string>> = {
    'pt-PT': { [CODE]: 'Texto em português' },
    'en-GB': { [CODE]: 'Text in English' },
  };
  return { supported: ['pt-PT', 'en-GB'], catalogOf: (locale) => catalogs[locale]! };
}

afterEach(() => {
  useLocaleRegistryForTesting();
  vi.unstubAllEnvs();
});

describe('catálogo de erros e idioma da instalação (ADR-0048)', () => {
  beforeEach(() => {
    useLocaleRegistryForTesting();
  });

  it('usa o texto pt-PT do catálogo real por omissão', () => {
    expect(activeLocale()).toBe(DEFAULT_LOCALE);
    expect(textOrCode(CODE)).toBe(PT);
  });

  it('devolve o próprio código quando o catálogo não tem o texto', () => {
    expect(textOrCode('CODIGO_QUE_NAO_EXISTE')).toBe('CODIGO_QUE_NAO_EXISTE');
  });

  it('recusa definir como idioma da instalação um idioma sem catálogo', () => {
    expect(() => setActiveLocale('en-GB')).toThrow('unsupported installation locale');
    expect(activeLocale()).toBe(DEFAULT_LOCALE);
  });

  it('a troca de idioma altera o texto do pedido seguinte', () => {
    useLocaleRegistryForTesting(twoLocales());
    expect(textOrCode(CODE)).toBe('Texto em português');

    setActiveLocale('en-GB');

    expect(textOrCode(CODE)).toBe('Text in English');
  });

  it('um texto já construído não muda quando o idioma muda', () => {
    useLocaleRegistryForTesting(twoLocales());
    const stored = textOrCode(CODE); // o que ficou gravado, como string

    setActiveLocale('en-GB');

    expect(stored).toBe('Texto em português');
    expect(textOrCode(CODE)).toBe('Text in English');
  });

  it('textOrCodeIn usa o idioma pedido, sem mudar o da instalação', () => {
    useLocaleRegistryForTesting(twoLocales());
    expect(textOrCodeIn('en-GB', CODE)).toBe('Text in English');
    expect(activeLocale()).toBe('pt-PT');
  });

  it('os textos de arranque seguem APP_LOCALE, e um valor sem catálogo falha o arranque', () => {
    vi.stubEnv('SESSION_SECRET', 'x'.repeat(40));
    vi.stubEnv('DATABASE_URL', 'postgresql://dummy@localhost/dummy');
    vi.stubEnv('APP_LOCALE', 'fr-FR');
    // O erro sai em pt-PT: o idioma pedido não tem catálogo.
    expect(() => loadConfig()).toThrow('APP_LOCALE indica um idioma sem catálogo completo');
  });

  it('APP_LOCALE válido é devolvido em loadConfig sem mudar o idioma da instalação', () => {
    vi.stubEnv('SESSION_SECRET', 'x'.repeat(40));
    vi.stubEnv('DATABASE_URL', 'postgresql://dummy@localhost/dummy');
    vi.stubEnv('APP_LOCALE', 'pt-PT');
    expect(loadConfig().appLocale).toBe('pt-PT');
    expect(activeLocale()).toBe(DEFAULT_LOCALE);
  });
});
