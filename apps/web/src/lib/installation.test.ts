import { afterEach, describe, expect, it } from 'vitest';
import {
  applyInstallation,
  installationLocale,
  loadInstallation,
  STARTUP_TIMEOUT_MS,
  supportedLanguages,
  type PublicInstance,
} from './installation';
import { formatDate } from './format';

afterEach(() => {
  applyInstallation({ language: 'pt-PT', supportedLanguages: ['pt-PT'] });
});

describe('idioma da instalação (ADR-0048)', () => {
  it('começa em pt-PT, o único idioma com catálogo', () => {
    expect(installationLocale()).toBe('pt-PT');
    expect(supportedLanguages()).toEqual(['pt-PT']);
  });

  it('o arranque tem um tempo limite curto', () => {
    expect(STARTUP_TIMEOUT_MS).toBe(3000);
  });

  it('com a API a responder, aplica o idioma da instalação', async () => {
    const pub: PublicInstance = { registrationOpen: false, firstAccess: false, language: 'en-GB', supportedLanguages: ['en-GB'] };

    const result = await loadInstallation(() => Promise.resolve(pub));

    expect(result).toEqual(pub);
    expect(installationLocale()).toBe('en-GB');
  });

  it('com a API parada (ligação recusada), devolve null e desenha com o idioma por omissão', async () => {
    // Nada escuta na porta 9: a ligação é recusada de imediato, como com a API desligada.
    const result = await loadInstallation((signal) =>
      fetch('http://127.0.0.1:9/api/v1/instance/public', { signal }).then((r) => r.json() as Promise<PublicInstance>),
    );

    expect(result).toBeNull();
    expect(installationLocale()).toBe('pt-PT');
  });

  it('com a API a não responder, expira no tempo limite mesmo que o pedido ignore o cancelamento', async () => {
    const started = Date.now();
    // Um pedido que nunca termina e ignora o sinal de cancelamento: o arranque não pode ficar preso.
    const result = await loadInstallation(() => new Promise<PublicInstance>(() => {}), 50);

    expect(result).toBeNull();
    expect(Date.now() - started).toBeLessThan(1000);
    expect(installationLocale()).toBe('pt-PT');
  });

  it('ao expirar, cancela o pedido pendente', async () => {
    let aborted = false;
    await loadInstallation(
      (signal) =>
        new Promise<PublicInstance>((_, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true;
            reject(new Error('aborted'));
          });
        }),
      50,
    );

    expect(aborted).toBe(true);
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
