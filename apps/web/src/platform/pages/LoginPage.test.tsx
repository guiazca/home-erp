// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { LoginPage } from './LoginPage';
import { ME, mockApi, renderWithClient } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('LoginPage', () => {
  it('signs in with the typed credentials', async () => {
    const calls = mockApi({ 'GET /instance/public': { body: { registrationOpen: true } }, 'POST /auth/login': { body: ME } });
    renderWithClient(<LoginPage />);

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'teste@exemplo.local' } });
    fireEvent.change(screen.getByLabelText('Palavra-passe'), { target: { value: 'senha-teste' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/auth/login')).toBe(true));
    expect(calls.find((c) => c.path === '/auth/login')!.body).toEqual({ email: 'teste@exemplo.local', password: 'senha-teste' });
  });

  it('shows the server problem in an alert and keeps the form usable', async () => {
    mockApi({
      'GET /instance/public': { body: { registrationOpen: true } },
      'POST /auth/login': { status: 401, body: { type: 'x', title: 'Não autorizado', status: 401, detail: 'Credenciais inválidas.' } },
    });
    renderWithClient(<LoginPage />);

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@exemplo.local' } });
    fireEvent.change(screen.getByLabelText('Palavra-passe'), { target: { value: 'errada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Credenciais inválidas.');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Entrar' }).disabled).toBe(false);
    // UI-014: the error is tied to the fields it refers to, not only shown above them.
    for (const label of ['Email', 'Palavra-passe']) {
      const field = screen.getByLabelText(label);
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(field.getAttribute('aria-describedby')?.split(' ')).toContain(alert.id);
    }
  });

  // WEB-13-01: the sentence of the server was shown as it came, even with a catalogue code.
  it('shows the text of the catalogue for the code of the problem, not the sentence of the server', async () => {
    mockApi({
      'GET /instance/public': { body: { registrationOpen: true } },
      'POST /auth/login': {
        status: 401,
        body: { type: 'x', title: 'Unauthorized', status: 401, detail: 'internal detail', messageCode: 'AUTH_INVALID_CREDENTIALS' },
      },
    });
    renderWithClient(<LoginPage />);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@exemplo.local' } });
    fireEvent.change(screen.getByLabelText('Palavra-passe'), { target: { value: 'errada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Credenciais inválidas.');
    expect(alert.textContent).not.toContain('internal detail');
  });

  it('says that there is no connection, without marking the fields as wrong', async () => {
    mockApi({
      'GET /instance/public': { body: { registrationOpen: true } },
      'POST /auth/login': () => Promise.reject(new TypeError('Failed to fetch')),
    });
    renderWithClient(<LoginPage />);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@exemplo.local' } });
    fireEvent.change(screen.getByLabelText('Palavra-passe'), { target: { value: 'certa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/contactar o servidor/);
    expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBeNull();
  });

  it('warns when the invite token in the address is malformed, and keeps the normal login', async () => {
    window.location.hash = '#convite=token-invalido';
    mockApi({ 'GET /instance/public': { body: { registrationOpen: true } } });
    renderWithClient(<LoginPage />);

    expect((await screen.findByRole('status')).textContent).toMatch(/convite.*não é válido/i);
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeTruthy();
    window.location.hash = '';
  });

  it('switches to registration, asking for the name and a 12-character password', async () => {
    mockApi({ 'GET /instance/public': { body: { registrationOpen: true } } });
    renderWithClient(<LoginPage />);

    fireEvent.click(await screen.findByRole('button', { name: /criar|registar/i }));
    expect(screen.getByLabelText('O seu nome')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Palavra-passe').minLength).toBe(12);
    expect(screen.getByText('Mínimo de 12 caracteres.')).toBeTruthy();
  });

  it('tells the user when registration is closed', async () => {
    mockApi({ 'GET /instance/public': { body: { registrationOpen: false } } });
    renderWithClient(<LoginPage />);
    expect(await screen.findByText(/registo de novos utilizadores está fechado/i)).toBeTruthy();
  });
});
