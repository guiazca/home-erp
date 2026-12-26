// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { accountThemeToApply, applyInitialTheme, applyTheme, currentTheme, resolveTheme, installedThemes, storeTheme } from './theme';

const cfg = (c: unknown) => ((window as Window & { __HOME_ERP_CONFIG__?: unknown }).__HOME_ERP_CONFIG__ = c);
const INSTALLED = ['alto-contraste'];

describe('resolução de tema', () => {
  it('a escolha da pessoa vence a instalação', () => {
    expect(resolveTheme('dark', 'alto-contraste', INSTALLED)).toBe('dark');
  });
  it('sem escolha, usa o tema da instalação', () => {
    expect(resolveTheme(null, 'alto-contraste', INSTALLED)).toBe('alto-contraste');
  });
  it('sem nenhum dos dois, é automático', () => {
    expect(resolveTheme(null, undefined, INSTALLED)).toBe('auto');
  });
  it('ids que a instalação não montou são ignorados', () => {
    expect(resolveTheme('qualquer', 'outro', INSTALLED)).toBe('auto');
  });
});

describe('configuração da instalação', () => {
  beforeEach(() => {
    window.localStorage.clear();
    cfg(undefined);
    document.documentElement.removeAttribute('data-theme');
    document.head.querySelectorAll('link[data-home-erp-theme]').forEach((l) => l.remove());
  });

  it('lista só ids seguros e não reservados', () => {
    cfg({ themes: ['alto-contraste', 'Mau Nome', '../x', 'dark', '1ruim'] });
    expect(installedThemes()).toEqual(['alto-contraste']);
  });

  it('um tema da instalação ganha atributo e folha de estilo; auto remove ambos', () => {
    cfg({ themes: ['alto-contraste'], theme: 'alto-contraste' });
    expect(applyInitialTheme()).toBe('alto-contraste');
    expect(document.documentElement.getAttribute('data-theme')).toBe('alto-contraste');
    expect(document.head.querySelector<HTMLLinkElement>('link[data-home-erp-theme]')?.getAttribute('href')).toBe(
      '/themes/alto-contraste.css',
    );
    applyTheme('auto');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(document.head.querySelectorAll('link[data-home-erp-theme]')).toHaveLength(0);
  });

  it('a escolha guardada prevalece sobre a instalação', () => {
    cfg({ themes: ['alto-contraste'], theme: 'alto-contraste' });
    storeTheme('light');
    expect(currentTheme()).toBe('light');
  });
});

describe('completude em runtime', () => {
  it('lê os primitivos do tema central e aponta os que um tema não define', async () => {
    const style = document.createElement('style');
    style.textContent = ':root { --brand-navy: #000; --brand-ice: #fff; --slate-50: #f8fafc; } ';
    document.head.appendChild(style);
    const { centralPrimitives } = await import('./theme');
    expect([...centralPrimitives()].sort()).toEqual(['--brand-ice', '--brand-navy', '--slate-50']);
    style.remove();
  });

  describe('themeGaps', () => {
    const central = document.createElement('style');
    const mountThemeLink = (id: string, css: string) => {
      const style = document.createElement('style');
      style.textContent = css;
      document.head.appendChild(style);
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.setAttribute('data-home-erp-theme', id);
      document.head.appendChild(link);
      // jsdom does not load <link>, so tie the parsed sheet to its owner node by hand.
      Object.defineProperty(style.sheet!, 'ownerNode', { value: link });
      Object.defineProperty(link, 'sheet', { value: style.sheet });
      return link;
    };

    afterEach(() => {
      document.head.querySelectorAll('style, link[data-home-erp-theme]').forEach((el) => el.remove());
    });

    // Regression: CSSOM serialises the attribute selector with double quotes
    // (`:root[data-theme="…"]`), so comparing against single quotes never matched and every
    // central primitive was reported as missing, even when the theme defined it.
    it('recognises a declaration in its own theme block', async () => {
      central.textContent = ':root { --brand-navy: #000; --brand-ice: #fff; } ';
      document.head.appendChild(central);
      mountThemeLink('alto-contraste', ":root[data-theme='alto-contraste'] { --brand-navy: #111; } ");
      const { themeGaps } = await import('./theme');
      expect(await themeGaps('alto-contraste')).toEqual(['--brand-ice']);
      central.remove();
    });

    it('ignores declarations that live in another theme’s block', async () => {
      central.textContent = ':root { --brand-navy: #000; --brand-ice: #fff; --slate-50: #f8fafc; }';
      document.head.appendChild(central);
      mountThemeLink('alto', ":root[data-theme='outro'] { --brand-navy: #111; }");
      const { themeGaps } = await import('./theme');
      expect(await themeGaps('alto')).toEqual(['--brand-ice', '--brand-navy', '--slate-50']);
      central.remove();
    });

    it('reports nothing for a reserved id, or when no theme link is mounted', async () => {
      mountThemeLink('dark', ":root[data-theme='dark'] { --brand-ice: #fff; }");
      const { themeGaps } = await import('./theme');
      expect(await themeGaps('dark')).toEqual([]);
      expect(await themeGaps('ausente')).toEqual([]);
    });

    it('says every central primitive is missing when the stylesheet fails to load', async () => {
      central.textContent = ':root { --brand-navy: #000; --brand-ice: #fff; --slate-50: #f8fafc; }';
      document.head.appendChild(central);
      const link = document.createElement('link');
      link.setAttribute('data-home-erp-theme', 'partido');
      document.head.appendChild(link);
      const { themeGaps } = await import('./theme');

      const gaps = themeGaps('partido');
      link.dispatchEvent(new Event('error'));

      expect(await gaps).toEqual(['--brand-ice', '--brand-navy', '--slate-50']);
      central.remove();
    });
  });
});

describe('tema da conta', () => {
  it('um modo do sistema ou um tema da instalação aplica-se ao entrar', () => {
    expect(accountThemeToApply('dark', INSTALLED)).toBe('dark');
    expect(accountThemeToApply('auto', INSTALLED)).toBe('auto');
    expect(accountThemeToApply('alto-contraste', INSTALLED)).toBe('alto-contraste');
  });
  it('um tema que a instalação deixou de montar não se aplica', () => {
    expect(accountThemeToApply('outro-tema', INSTALLED)).toBeNull();
  });
  it('sem tema na conta, nada muda no dispositivo', () => {
    expect(accountThemeToApply(null, INSTALLED)).toBeNull();
    expect(accountThemeToApply(undefined, INSTALLED)).toBeNull();
  });
});
