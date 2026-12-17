// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UsersSettingsPage } from './UsersSettingsPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Issue #152 (UI-009): a read-only member sees the registration state but no control that changes it.
describe('quem só pode ler (issue #152)', () => {
  it('vê o estado do registo, mas não oferece alterá-lo, mesmo sendo administrador da instância', async () => {
    mockApi({
      'GET /instance': { body: { registrationOpen: true, isInstanceAdmin: true } },
    });
    renderWithClient(<UsersSettingsPage />, { ...ME, readOnly: true });
    expect(await screen.findByText('Registo de novos utilizadores')).toBeTruthy();
    expect(screen.getByText('Aberto')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Fechar o registo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Abrir o registo' })).toBeNull();
  });
});
