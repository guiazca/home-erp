// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { applyInitialTheme, applyTheme, resolveTheme, storeTheme, deploymentTheme } from './theme';

describe('resolução de tema', () => {
  it('a escolha da pessoa vence o tema da instalação', () => {
    expect(resolveTheme('dark', 'alto-contraste')).toBe('dark');
  });
  it('sem escolha, usa o tema da instalação', () => {
    expect(resolveTheme(null, 'alto-contraste')).toBe('alto-contraste');
  });
  it('sem nenhum dos dois, é automático', () => {
    expect(resolveTheme(null, undefined)).toBe('auto');
  });
  it('valores inválidos são ignorados', () => {
    expect(resolveTheme('qualquer', 'outro')).toBe('auto');
    expect(resolveTheme(null, 'light-dark')).toBe('auto');
  });
});

describe('aplicação no documento', () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete (window as Window & { __HOME_ERP_CONFIG__?: unknown }).__HOME_ERP_CONFIG__;
    document.documentElement.removeAttribute('data-theme');
  });

  it('auto remove o atributo; um tema nomeado define-o', () => {
    applyTheme('alto-contraste');
    expect(document.documentElement.getAttribute('data-theme')).toBe('alto-contraste');
    applyTheme('auto');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('lê o tema da instalação injetado em window.__HOME_ERP_CONFIG__', () => {
    (window as Window & { __HOME_ERP_CONFIG__?: unknown }).__HOME_ERP_CONFIG__ = { theme: 'dark' };
    expect(deploymentTheme()).toBe('dark');
    expect(applyInitialTheme()).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('a escolha guardada prevalece no arranque', () => {
    (window as Window & { __HOME_ERP_CONFIG__?: unknown }).__HOME_ERP_CONFIG__ = { theme: 'dark' };
    storeTheme('light');
    expect(applyInitialTheme()).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });
});
