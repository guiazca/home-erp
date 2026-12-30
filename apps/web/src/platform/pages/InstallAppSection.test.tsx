// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '../../i18n';
import { listenForInstallPrompt } from '../../lib/install-prompt';
import { InstallAppPage } from './InstallAppPage';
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

const CHOICES = [
  { module: null, href: '/app/home-erp/instalar' },
  { module: 'video-downloads', href: '/app/videos/instalar' },
];

describe('InstallAppSection', () => {
  it('links to the installation page of each app, by its name', () => {
    render(<InstallAppSection choices={CHOICES} />);
    expect(screen.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Home ERP completo', '/app/home-erp/instalar'],
      ['Descarregador de vídeos', '/app/videos/instalar'],
    ]);
  });

  it('inside an installed app offers no links, which could not install from there', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    render(<InstallAppSection choices={CHOICES} />);
    expect(screen.getByText(/Para instalar outro módulo, abra o Home ERP no browser/)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('InstallAppPage', () => {
  it('explains the steps for iPhone and Android when the browser offers nothing', () => {
    render(<InstallAppPage module={null} />);
    expect(screen.getByRole('heading', { name: 'Instalar Home ERP completo' })).toBeTruthy();
    expect(screen.getByText(/iPhone/)).toBeTruthy();
    expect(screen.getByText(/Android/)).toBeTruthy();
    expect(screen.queryByRole('button', BUTTON)).toBeNull();
    expect(screen.queryByText(HTTPS_WARNING)).toBeNull();
  });

  it('shows the button when the browser can install, and asks it on click', async () => {
    const prompt = vi.fn(() => Promise.resolve({ outcome: 'dismissed' }));
    render(<InstallAppPage module={null} />);
    offer(prompt);
    fireEvent.click(screen.getByRole('button', BUTTON));
    expect(prompt).toHaveBeenCalledOnce();
    // The offer is spent: the steps stay, so the person can still install.
    await waitFor(() => expect(screen.queryByRole('button', BUTTON)).toBeNull());
    expect(screen.getByText(/Android/)).toBeTruthy();
  });

  it('says that the address has no HTTPS, instead of promising an installation', () => {
    vi.stubGlobal('isSecureContext', false);
    render(<InstallAppPage module={null} />);
    expect(screen.getByText(HTTPS_WARNING)).toBeTruthy();
  });

  it('inside the installed app says so and shows no steps', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    render(<InstallAppPage module={null} />);
    expect(screen.getByText('Já está a usar a aplicação instalada.')).toBeTruthy();
    expect(screen.queryByText(/iPhone/)).toBeNull();
  });

  it('at the address of a module, names that module', () => {
    render(<InstallAppPage module="video-downloads" />);
    expect(screen.getByRole('heading', { name: 'Instalar Descarregador de vídeos' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Voltar ao perfil' }).getAttribute('href')).toBe('/perfil');
  });
});
