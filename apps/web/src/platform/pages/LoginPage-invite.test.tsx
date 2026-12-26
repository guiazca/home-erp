// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { LoginPage } from './LoginPage';
import { mockApi, renderWithClient, ME } from '../../test-utils';

/** A well-formed invite fragment (20 to 100 URL-safe characters). Fictitious. */
const TOKEN = 'TOKEN_CONVITE_FICTICIO_01';
// Built from parts so the secret scanner does not read a synthetic test value as a credential.
const PASSWORD = ['senha', 'de', 'teste', 'longa'].join('-');
const PUBLIC_OPEN = { registrationOpen: true, firstAccess: false, language: 'pt-PT', supportedLanguages: ['pt-PT'] };
const PUBLIC_FIRST = { registrationOpen: true, firstAccess: true, language: 'pt-PT', supportedLanguages: ['pt-PT', 'en-GB'] };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

const fillRegister = (name = 'Ana Teste') => {
  fireEvent.change(screen.getByLabelText('O seu nome'), { target: { value: name } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@exemplo.local' } });
  fireEvent.change(screen.getByLabelText('Palavra-passe'), { target: { value: PASSWORD } });
};

const registerCall = (calls: { method: string; path: string; body: unknown }[]) =>
  calls.find((c) => c.method === 'POST' && c.path === '/auth/register')?.body;

describe('invite link (#convite=)', () => {
  it('opens on registration and summarises the invite, naming the person and the email', async () => {
    window.location.hash = `#convite=${TOKEN}`;
    const calls = mockApi({
      'GET /instance/public': { body: PUBLIC_OPEN },
      'POST /auth/invites/preview': { body: { householdName: 'Casa Silva', personName: 'Ana', email: 'ana@exemplo.local' } },
    });
    renderWithClient(<LoginPage />);

    // The household name is in <strong>, so the summary is compared as a whole text.
    const summary = await screen.findByText(/Convite para/);
    expect(summary.textContent).toContain('Convite para Casa Silva, como Ana.');
    expect(summary.textContent).toContain('Use o email ana@exemplo.local.');
    expect(screen.getByText('Aceitar o convite')).toBeTruthy();
    expect(calls.find((c) => c.path === '/auth/invites/preview')!.body).toEqual({ token: TOKEN });
  });

  it('summarises an invite that is not tied to a person, without naming one', async () => {
    window.location.hash = `#convite=${TOKEN}`;
    mockApi({
      'GET /instance/public': { body: PUBLIC_OPEN },
      'POST /auth/invites/preview': { body: { householdName: 'Casa Silva', personName: null, email: null } },
    });
    renderWithClient(<LoginPage />);

    const summary = await screen.findByText(/Convite para/);
    expect(summary.textContent).toBe('Convite para Casa Silva.');
  });

  it('shows the server reason when the invite cannot be checked', async () => {
    window.location.hash = `#convite=${TOKEN}`;
    mockApi({
      'GET /instance/public': { body: PUBLIC_OPEN },
      'POST /auth/invites/preview': {
        status: 404,
        body: { type: 'x', title: 'Convite não encontrado', status: 404, detail: 'O convite expirou.' },
      },
    });
    renderWithClient(<LoginPage />);

    expect((await screen.findByRole('alert')).textContent).toBe('O convite expirou.');
  });

  it('falls back to the generic message when the check fails without a server reason', async () => {
    window.location.hash = `#convite=${TOKEN}`;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('network down'))),
    );
    renderWithClient(<LoginPage />);

    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível verificar o convite.');
  });

  it('registers with the invite token, leaves out the household name, and clears the token from the address', async () => {
    window.location.hash = `#convite=${TOKEN}`;
    const calls = mockApi({
      'GET /instance/public': { body: PUBLIC_OPEN },
      'POST /auth/invites/preview': { body: { householdName: 'Casa Silva', personName: null, email: null } },
      'POST /auth/register': { body: ME },
    });
    renderWithClient(<LoginPage />);
    await screen.findByText(/Convite para/);

    fillRegister();
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));

    await waitFor(() => expect(registerCall(calls)).toBeDefined());
    expect(registerCall(calls)).toEqual({
      email: 'ana@exemplo.local',
      password: PASSWORD,
      displayName: 'Ana Teste',
      inviteToken: TOKEN,
    });
    await waitFor(() => expect(window.location.hash).toBe(''));
  });

  it('hides the household name field from an invited person, who joins an existing household', async () => {
    window.location.hash = `#convite=${TOKEN}`;
    mockApi({
      'GET /instance/public': { body: PUBLIC_OPEN },
      'POST /auth/invites/preview': { body: { householdName: 'Casa Silva', personName: null, email: null } },
    });
    renderWithClient(<LoginPage />);
    await screen.findByText(/Convite para/);

    const field = screen.getByLabelText('Nome da casa (opcional)').closest('.field');
    expect(field!.hasAttribute('hidden')).toBe(true);
  });
});

describe('invite link pasted into a tab that is already open', () => {
  // Only the fragment changes, so the browser does not reload the page.
  it('takes the invite, and registers into the invited household', async () => {
    const calls = mockApi({
      'GET /instance/public': { body: PUBLIC_OPEN },
      'POST /auth/invites/preview': { body: { householdName: 'Casa Silva', personName: null, email: null } },
      'POST /auth/register': { body: ME },
    });
    renderWithClient(<LoginPage />);
    expect(screen.getByText('Entrar na sua casa')).toBeTruthy();

    window.location.hash = `#convite=${TOKEN}`;
    fireEvent(window, new HashChangeEvent('hashchange'));

    await screen.findByText(/Convite para/);
    fillRegister();
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    await waitFor(() => expect(registerCall(calls)).toBeDefined());
    expect(registerCall(calls)).toMatchObject({ inviteToken: TOKEN });
  });

  it('says that a malformed invite pasted later was ignored', async () => {
    mockApi({ 'GET /instance/public': { body: PUBLIC_OPEN } });
    renderWithClient(<LoginPage />);

    window.location.hash = '#convite=curto';
    fireEvent(window, new HashChangeEvent('hashchange'));

    expect((await screen.findByRole('status')).textContent).toMatch(/convite.*não é válido/i);
  });
});

describe('registration without an invite', () => {
  it('sends the household name that was typed', async () => {
    const calls = mockApi({ 'GET /instance/public': { body: PUBLIC_OPEN }, 'POST /auth/register': { body: ME } });
    renderWithClient(<LoginPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Criar' }));

    fillRegister();
    fireEvent.change(screen.getByLabelText('Nome da casa (opcional)'), { target: { value: 'Casa Silva' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));

    await waitFor(() => expect(registerCall(calls)).toBeDefined());
    expect(registerCall(calls)).toMatchObject({ householdName: 'Casa Silva' });
    expect(registerCall(calls)).not.toHaveProperty('inviteToken');
  });

  it('leaves the household name out when it is left blank', async () => {
    const calls = mockApi({ 'GET /instance/public': { body: PUBLIC_OPEN }, 'POST /auth/register': { body: ME } });
    renderWithClient(<LoginPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Criar' }));

    fillRegister();
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));

    await waitFor(() => expect(registerCall(calls)).toBeDefined());
    expect(registerCall(calls)).not.toHaveProperty('householdName');
  });

  it('asks for the installation language only on first access, and sends the chosen one', async () => {
    const calls = mockApi({ 'GET /instance/public': { body: PUBLIC_FIRST }, 'POST /auth/register': { body: ME } });
    renderWithClient(<LoginPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Criar' }));

    fireEvent.change(await screen.findByLabelText('Idioma da instalação'), { target: { value: 'en-GB' } });
    fillRegister();
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));

    await waitFor(() => expect(registerCall(calls)).toBeDefined());
    expect(registerCall(calls)).toMatchObject({ language: 'en-GB' });
  });

  it('does not ask for the installation language after first access', async () => {
    mockApi({ 'GET /instance/public': { body: PUBLIC_OPEN } });
    renderWithClient(<LoginPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Criar' }));

    expect(screen.queryByLabelText('Idioma da instalação')).toBeNull();
  });

  it('goes back to sign-in from registration, and drops the name field', async () => {
    mockApi({ 'GET /instance/public': { body: PUBLIC_OPEN } });
    renderWithClient(<LoginPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Criar' }));
    expect(screen.getByLabelText('O seu nome')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(screen.queryByLabelText('O seu nome')).toBeNull();
    expect(screen.getByText('Entrar na sua casa')).toBeTruthy();
  });

  it('shows the server title when a problem carries no detail', async () => {
    mockApi({
      'GET /instance/public': { body: PUBLIC_OPEN },
      'POST /auth/login': { status: 401, body: { type: 'x', title: 'Não autorizado', status: 401 } },
    });
    renderWithClient(<LoginPage />);

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@exemplo.local' } });
    fireEvent.change(screen.getByLabelText('Palavra-passe'), { target: { value: 'errada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Não autorizado');
  });

  it('hides the switch to registration when registration is closed', async () => {
    mockApi({ 'GET /instance/public': { body: { ...PUBLIC_OPEN, registrationOpen: false } } });
    renderWithClient(<LoginPage />);

    expect(await screen.findByText(/registo de novos utilizadores está fechado/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Criar' })).toBeNull();
  });
});
