import { afterEach, describe, expect, it } from 'vitest';
import { applyInstallation, installationLocale, supportedLanguages } from './installation';
import { formatDate } from './format';

afterEach(() => {
  applyInstallation({ language: 'pt-PT', supportedLanguages: ['pt-PT'] });
});

describe('idioma da instalação (ADR-0048)', () => {
  it('começa em pt-PT, o único idioma com catálogo', () => {
    expect(installationLocale()).toBe('pt-PT');
    expect(supportedLanguages()).toEqual(['pt-PT']);
  });

  it('a formatação por omissão segue o idioma aplicado', () => {
    // en-GB só para este teste: a data tem de sair diferente, senão o teste não prova nada.
    const inPortuguese = formatDate('2026-12-21', 'pt-PT');
    const inEnglish = formatDate('2026-12-21', 'en-GB');
    expect(inEnglish).not.toBe(inPortuguese);

    applyInstallation({ language: 'en-GB', supportedLanguages: ['en-GB'] });

    expect(installationLocale()).toBe('en-GB');
    expect(formatDate('2026-12-21')).toBe(inEnglish);
  });
});
