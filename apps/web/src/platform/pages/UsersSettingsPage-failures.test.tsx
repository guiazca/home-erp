// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { UsersSettingsPage } from './UsersSettingsPage';
import { ME, mockApi, renderWithClient } from '../../test-utils';

afterEach(() => cleanup());

const instance = (overrides: Record<string, unknown> = {}) => ({
  registrationOpen: true,
  isInstanceAdmin: true,
  language: 'pt-PT',
  supportedLanguages: ['pt-PT', 'en'],
  ...overrides,
});

describe('UsersSettingsPage: reopening the registration', () => {
  it('reopens a closed registration with a PATCH that sets open to true', async () => {
    const calls = mockApi({
      'GET /instance': { body: instance({ registrationOpen: false }) },
      'PATCH /instance/registration': { body: instance({ registrationOpen: true }) },
    });
    renderWithClient(<UsersSettingsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Abrir o registo' }));

    expect(await screen.findByRole('button', { name: 'Fechar o registo' })).toBeTruthy();
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ path: '/instance/registration', body: { open: true } });
  });
});

describe('UsersSettingsPage: a refused registration change', () => {
  it('shows the server detail when the change is refused', async () => {
    mockApi({
      'GET /instance': { body: instance() },
      'PATCH /instance/registration': { status: 403, body: { title: 'Proibido', status: 403, detail: 'Sem permissão fictícia.' } },
    });
    renderWithClient(<UsersSettingsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Fechar o registo' }));

    expect(await screen.findByText('Sem permissão fictícia.')).toBeTruthy();
  });

  it('falls back to the title when the refusal has no detail', async () => {
    mockApi({
      'GET /instance': { body: instance() },
      'PATCH /instance/registration': { status: 500, body: { title: 'Falha ao gravar' } },
    });
    renderWithClient(<UsersSettingsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Fechar o registo' }));

    expect(await screen.findByText('Falha ao gravar')).toBeTruthy();
  });
});

describe('UsersSettingsPage: saving the installation language', () => {
  it('saves the current language when the person does not change it', async () => {
    const calls = mockApi({
      'GET /instance': { body: instance() },
      'PATCH /instance/language': { body: instance() },
    });
    renderWithClient(<UsersSettingsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Guardar idioma' }));

    await waitFor(() => expect(calls.some((c) => c.path === '/instance/language')).toBe(true));
    expect(calls.find((c) => c.path === '/instance/language')?.body).toEqual({ language: 'pt-PT' });
  });

  it('shows the refusal and does not claim the language was saved', async () => {
    mockApi({
      'GET /instance': { body: instance() },
      'PATCH /instance/language': {
        status: 422,
        body: { title: 'Idioma inválido', status: 422, detail: 'Idioma não suportado fictício.' },
      },
    });
    renderWithClient(<UsersSettingsPage me={ME} />);

    fireEvent.change(await screen.findByLabelText('Idioma da instalação'), { target: { value: 'en' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar idioma' }));

    expect(await screen.findByText('Idioma não suportado fictício.')).toBeTruthy();
    expect(screen.queryByText('Idioma guardado.')).toBeNull();
  });
});
