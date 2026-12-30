// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '../../i18n';
import { listenForInstallPrompt } from '../../lib/install-prompt';
import { InstallAppSection } from './InstallAppSection';

const BUTTON = { name: 'Instalar neste dispositivo' };
const HTTPS_WARNING = /não usa HTTPS/;
let stop: () => void;

beforeEach(() => {
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  stop = listenForInstallPrompt();
});
afterEach(() => {
  cleanup();
  stop();
  vi.unstubAllGlobals();
});

function offer(prompt: () => Promise<unknown>) {
  act(() => void window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt })));
}

describe('InstallAppSection', () => {
  it('explains the steps for iPhone and Android when the browser offers nothing', () => {
    render(<InstallAppSection />);
    expect(screen.getByRole('heading', { name: 'Instalar no telemóvel' })).toBeTruthy();
    expect(screen.getByText(/iPhone/)).toBeTruthy();
    expect(screen.getByText(/Android/)).toBeTruthy();
    expect(screen.queryByRole('button', BUTTON)).toBeNull();
    expect(screen.queryByText(HTTPS_WARNING)).toBeNull();
  });

  it('shows the button when the browser can install, and asks it on click', async () => {
    const prompt = vi.fn(() => Promise.resolve({ outcome: 'dismissed' }));
    render(<InstallAppSection />);
    offer(prompt);
    fireEvent.click(screen.getByRole('button', BUTTON));
    expect(prompt).toHaveBeenCalledOnce();
    // The offer is spent: the steps stay, so the person can still install.
    await waitFor(() => expect(screen.queryByRole('button', BUTTON)).toBeNull());
    expect(screen.getByText(/Android/)).toBeTruthy();
  });

  it('says that the address has no HTTPS, instead of promising an installation', () => {
    vi.stubGlobal('isSecureContext', false);
    render(<InstallAppSection />);
    expect(screen.getByText(HTTPS_WARNING)).toBeTruthy();
  });

  it('inside the installed app says so and shows no steps', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    render(<InstallAppSection />);
    expect(screen.getByText('Já está a usar a aplicação instalada.')).toBeTruthy();
    expect(screen.queryByText(/iPhone/)).toBeNull();
  });
});
