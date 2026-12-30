// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canInstall, isInstalled, listenForInstallPrompt, promptInstall, subscribeInstall } from './install-prompt';

function offer(outcome: 'accepted' | 'dismissed' = 'accepted') {
  const event = new Event('beforeinstallprompt', { cancelable: true });
  const prompt = vi.fn(() => Promise.resolve({ outcome }));
  window.dispatchEvent(Object.assign(event, { prompt }));
  return { event, prompt };
}

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  vi.unstubAllGlobals();
});

describe('install prompt', () => {
  it('keeps the offer of the browser, so a button can use it later', async () => {
    stop = listenForInstallPrompt();
    expect(canInstall()).toBe(false);
    const { event, prompt } = offer();
    expect(event.defaultPrevented).toBe(true);
    expect(canInstall()).toBe(true);
    expect(prompt).not.toHaveBeenCalled();

    await promptInstall();
    expect(prompt).toHaveBeenCalledOnce();
  });

  it('uses each offer once: the browser refuses a second prompt', async () => {
    stop = listenForInstallPrompt();
    const { prompt } = offer('dismissed');
    await Promise.all([promptInstall(), promptInstall()]);
    expect(prompt).toHaveBeenCalledOnce();
    expect(canInstall()).toBe(false);
  });

  it('tells the screen when the offer comes, and when the app is installed', () => {
    stop = listenForInstallPrompt();
    const changed = vi.fn();
    const unsubscribe = subscribeInstall(changed);
    offer();
    expect(changed).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('appinstalled'));
    expect(changed).toHaveBeenCalledTimes(2);
    expect(canInstall()).toBe(false);
    unsubscribe();
    offer();
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('knows when it runs as an installed app, on Android and on iPhone', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    expect(isInstalled()).toBe(false);
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(display-mode: standalone)' }));
    expect(isInstalled()).toBe(true);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('navigator', { standalone: true });
    expect(isInstalled()).toBe(true);
  });
});
