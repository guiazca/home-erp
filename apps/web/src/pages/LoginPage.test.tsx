// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { LoginPage } from './LoginPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('LoginPage', () => {
  it('signs in with the typed credentials', async () => {
    const calls = mockApi({ 'GET /instance/public': { body: { registrationOpen: true } }, 'POST /auth/login': { body: ME } });
    renderWithClient(<LoginPage />);

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'teste@exemplo.local' } });
    fireEvent.change(screen.getByLabelText('Palavra-passe'), { target: { value: 'palavra-passe-de-teste-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/auth/login')).toBe(true));
    expect(calls.find((c) => c.path === '/auth/login')!.body).toEqual({ email: 'teste@exemplo.local', password: 'palavra-passe-de-teste-123' });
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

    expect((await screen.findByRole('alert')).textContent).toBe('Credenciais inválidas.');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Entrar' }).disabled).toBe(false);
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
