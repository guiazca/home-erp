// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import i18next from '../../i18n';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { UsersSettingsPage } from './UsersSettingsPage';
import { ME, mockApi, renderWithClient } from '../../test-utils';

afterEach(() => {
  cleanup();
  // The page switches the whole app to the chosen language: each test starts from pt-PT.
  void i18next.changeLanguage('pt-PT');
});

const instance = (overrides: Record<string, unknown> = {}) => ({
  registrationOpen: true,
  isInstanceAdmin: true,
  language: 'pt-PT',
  supportedLanguages: ['pt-PT', 'en'],
  ...overrides,
});

describe('UsersSettingsPage: registration of new users', () => {
  it('lets the instance administrator close the registration, and sends that choice', async () => {
    const calls = mockApi({
      'GET /instance': { body: instance() },
      'PATCH /instance/registration': { body: instance({ registrationOpen: false }) },
    });
    renderWithClient(<UsersSettingsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Fechar o registo' }));

    expect(await screen.findByRole('button', { name: 'Abrir o registo' })).toBeTruthy();
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch).toMatchObject({ path: '/instance/registration', body: { open: false } });
  });

  it('explains, without a toggle, that only the instance administrator may change it', async () => {
    mockApi({ 'GET /instance': { body: instance({ isInstanceAdmin: false, registrationOpen: false }) } });
    renderWithClient(<UsersSettingsPage me={ME} />);

    expect(await screen.findByText('Só o administrador da instância (o primeiro utilizador) pode alterar isto.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Abrir o registo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fechar o registo' })).toBeNull();
  });

  it('hides the toggle from the administrator when the session is read-only', async () => {
    mockApi({ 'GET /instance': { body: instance() } });
    renderWithClient(<UsersSettingsPage me={{ ...ME, readOnly: true }} />);

    await screen.findByText('Registo de novos utilizadores');
    expect(screen.queryByRole('button', { name: 'Fechar o registo' })).toBeNull();
  });

  it('shows a load error instead of controls when the installation cannot be read', async () => {
    mockApi({ 'GET /instance': { status: 500, body: { title: 'Erro' } } });
    renderWithClient(<UsersSettingsPage me={ME} />);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Fechar o registo' })).toBeNull();
  });
});

describe('UsersSettingsPage: installation language', () => {
  it('saves the chosen language for the whole installation', async () => {
    const calls = mockApi({
      'GET /instance': { body: instance() },
      'PATCH /instance/language': { body: instance({ language: 'en' }) },
    });
    renderWithClient(<UsersSettingsPage me={ME} />);

    const select = await screen.findByLabelText('Idioma da instalação');
    fireEvent.change(select, { target: { value: 'en' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar idioma' }));

    // The whole app switches to the chosen language when the installation changes (ADR-0048).
    expect(await screen.findByText('Language saved.')).toBeTruthy();
    expect(calls.find((c) => c.method === 'PATCH' && c.path === '/instance/language')?.body).toEqual({ language: 'en' });
  });

  it('is not offered to a member who is not the instance administrator', async () => {
    mockApi({ 'GET /instance': { body: instance({ isInstanceAdmin: false }) } });
    renderWithClient(<UsersSettingsPage me={ME} />);

    await screen.findByText('Registo de novos utilizadores');
    expect(screen.queryByLabelText('Idioma da instalação')).toBeNull();
  });
});
