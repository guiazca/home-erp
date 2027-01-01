// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installChoices, installedAppReturn, onlyModule, webAppRoot } from './web-app';

const at = (pathname: string, search = '') => installedAppReturn({ pathname, search, hash: '' } as Location);
const installed = (matches: boolean) => vi.stubGlobal('matchMedia', () => ({ matches }));

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('which app this is', () => {
  it('comes from the address', () => {
    expect([webAppRoot('/videos'), onlyModule('/videos')]).toEqual(['/', null]);
    expect([webAppRoot('/app/videos/videos'), onlyModule('/app/videos/videos')]).toEqual(['/app/videos/', 'video-downloads']);
    expect([webAppRoot('/app/home-erp/contas'), onlyModule('/app/home-erp/contas')]).toEqual(['/app/home-erp/', null]);
    // Not an app of this release: the whole page, as for any unknown address.
    expect(webAppRoot('/app/outra/')).toBe('/');
  });
});

describe('what can be installed', () => {
  it('is the whole app and each active module, each at its own address', () => {
    expect(installChoices(['finance', 'video-downloads'])).toEqual([
      { module: null, href: '/app/home-erp/instalar' },
      { module: 'finance', href: '/app/financeiro/instalar' },
      { module: 'video-downloads', href: '/app/videos/instalar' },
      { module: 'warranties', href: '/app/garantias/instalar' },
    ]);
  });

  it('offers a screen of an application only while that application is on', () => {
    expect(installChoices(['video-downloads']).map((c) => c.module)).toEqual([null, 'video-downloads']);
  });
});

describe('return to the installed app after an external sign-in', () => {
  it('goes back to the app the window came from, keeping the answer in the address', () => {
    installed(true);
    expect(at('/app/correio/correio')).toBeNull();
    expect(at('/correio', '?ligacao=ok')).toBe('/app/correio/correio?ligacao=ok');
  });

  it('does not take the page of another module, nor the way out', () => {
    installed(true);
    at('/app/correio/');
    expect(at('/contas')).toBeNull();
    expect(at('/')).toBeNull();
  });

  it('leaves the browser alone, where nothing is installed', () => {
    installed(false);
    at('/app/correio/instalar');
    expect(at('/correio')).toBeNull();
  });

  it('opens the page as asked when the browser refuses storage', () => {
    installed(true);
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('refused');
      },
    });
    expect(at('/correio')).toBeNull();
  });
});
