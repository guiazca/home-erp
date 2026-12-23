// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ResetPasswordPage } from './ResetPasswordPage';
import { mockApi, renderWithClient } from '../../test-utils';

afterEach(() => cleanup());

const TOKEN = 'token-sintetico-com-vinte-chars';

const fill = (password: string, repeat: string) => {
  fireEvent.change(screen.getByLabelText('Nova palavra-passe'), { target: { value: password } });
  fireEvent.change(screen.getByLabelText('Repetir a nova'), { target: { value: repeat } });
  fireEvent.click(screen.getByRole('button', { name: 'Definir palavra-passe' }));
};

describe('ResetPasswordPage: the two passwords must match before anything is sent', () => {
  it('refuses different passwords locally and sends nothing', async () => {
    const calls = mockApi({ 'POST /auth/password-reset': { status: 204 } });
    renderWithClient(<ResetPasswordPage token={TOKEN} />);

    fill('nova-sintetica-123', 'outra-sintetica-456');

    expect(await screen.findByText('As duas palavras-passe não são iguais.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('sends the reset once the two passwords match, and says the sessions ended', async () => {
    const calls = mockApi({ 'POST /auth/password-reset': { status: 204 } });
    renderWithClient(<ResetPasswordPage token={TOKEN} />);

    fill('nova-sintetica-123', 'outra-sintetica-456');
    await screen.findByText('As duas palavras-passe não são iguais.');
    fill('nova-sintetica-123', 'nova-sintetica-123');

    expect(await screen.findByText('Palavra-passe definida. Todas as sessões anteriores terminaram.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/auth/password-reset')).toBe(true);
    expect(screen.queryByText('As duas palavras-passe não são iguais.')).toBeNull();
  });

  it('offers a way back to the sign-in page after the reset', async () => {
    mockApi({ 'POST /auth/password-reset': { status: 204 } });
    renderWithClient(<ResetPasswordPage token={TOKEN} />);

    fill('nova-sintetica-123', 'nova-sintetica-123');

    await waitFor(() => expect(screen.getByRole('link', { name: 'Entrar' }).getAttribute('href')).toBe('/'));
  });
});
