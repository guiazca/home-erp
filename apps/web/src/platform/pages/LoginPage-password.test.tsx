// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { LoginPage } from './LoginPage';
import { mockApi, renderWithClient } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('LoginPage: the password hint is described only when registering', () => {
  it('does not point the password field at the 12-character hint while signing in', async () => {
    mockApi({ 'GET /instance/public': { body: { registrationOpen: true } } });
    renderWithClient(<LoginPage />);

    const password = await screen.findByLabelText('Palavra-passe');
    expect(password.getAttribute('aria-describedby')).toBeNull();
    expect(document.getElementById('password-hint')).toBeNull();
  });

  it('describes the password field with the hint once registration is chosen', async () => {
    mockApi({ 'GET /instance/public': { body: { registrationOpen: true } } });
    renderWithClient(<LoginPage />);

    fireEvent.click(await screen.findByRole('button', { name: /criar|registar/i }));
    const password = screen.getByLabelText('Palavra-passe');
    expect(password.getAttribute('aria-describedby')).toBe('password-hint');
    expect(document.getElementById('password-hint')!.textContent).toBe('Mínimo de 12 caracteres.');
  });
});
