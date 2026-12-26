// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { ThemeSelect } from './ThemeSelect';
import { readStoredTheme, themeGaps } from './theme';
import { renderWithClient } from '../test-utils';
import { api } from '../lib/api';

vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api')>();
  return { ...actual, api: { ...actual.api, patch: vi.fn(() => Promise.resolve({})) } };
});

// The gap check reads the central sheet, which jsdom does not load: its answer is set per test.
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, themeGaps: vi.fn(() => Promise.resolve([] as string[])) };
});

type Win = Window & { __HOME_ERP_CONFIG__?: { theme?: unknown; themes?: unknown } };

beforeEach(() => {
  (window as Win).__HOME_ERP_CONFIG__ = { themes: ['alto', 'Dados Errados', 'dark'] };
});

afterEach(() => {
  cleanup();
  delete (window as Win).__HOME_ERP_CONFIG__;
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.querySelectorAll('link[data-home-erp-theme]').forEach((link) => link.remove());
  vi.mocked(themeGaps).mockResolvedValue([]);
});

describe('ThemeSelect: the options are the system modes plus the installed themes', () => {
  it('lists the three modes and only the installed theme ids that are safe and not reserved', () => {
    renderWithClient(<ThemeSelect />);

    const options = within(screen.getByRole('combobox'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(options).toEqual(['Automático', 'Claro', 'Escuro', 'alto']);
  });
});

describe('ThemeSelect: a choice is remembered and applied at once', () => {
  it('stores the chosen mode and sets it on the page', () => {
    renderWithClient(<ThemeSelect />);

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'dark' } });

    expect(readStoredTheme()).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('going back to automatic removes the page attribute', () => {
    renderWithClient(<ThemeSelect />);

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'light' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'auto' } });

    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('loads the style sheet of an installed theme when it is chosen', () => {
    renderWithClient(<ThemeSelect />);

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'alto' } });

    const link = document.querySelector<HTMLLinkElement>('link[data-home-erp-theme="alto"]');
    expect(link).not.toBeNull();
    expect(link!.getAttribute('href')).toBe('/themes/alto.css');
  });
});

describe('ThemeSelect: a theme missing central values says which ones', () => {
  it('shows the count and the names of the missing values', async () => {
    vi.mocked(themeGaps).mockResolvedValue(['--brand-ice', '--brand-ink']);
    renderWithClient(<ThemeSelect />);

    const warning = await screen.findByRole('status');
    expect(warning.textContent).toContain('faltam 2 primitivos (--brand-ice, --brand-ink)');
  });

  it('shows no warning when the theme has everything it needs', async () => {
    renderWithClient(<ThemeSelect />);

    await screen.findByRole('combobox');
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('ThemeSelect: a choice is also saved on the account', () => {
  it('sends the chosen theme to the profile, so it follows the person to other devices', () => {
    renderWithClient(<ThemeSelect />);

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'dark' } });

    expect(api.patch).toHaveBeenCalledWith('/profile', { preferences: { theme: 'dark' } });
  });

  it('keeps the device choice when the save fails', async () => {
    vi.mocked(api.patch).mockRejectedValueOnce(new Error('offline'));
    renderWithClient(<ThemeSelect />);

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'light' } });

    await Promise.resolve();
    expect(readStoredTheme()).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });
});
