// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ResetPasswordPage } from './ResetPasswordPage';
import { mockApi, renderWithClient } from '../../test-utils';

afterEach(() => cleanup());

describe('ResetPasswordPage shows the server message next to its field (#153)', () => {
  it('marks the new password field and shows the message there, not in the general alert', async () => {
    mockApi({
      'POST /auth/password-reset': {
        status: 400,
        body: { title: 'Dados inválidos.', status: 400, errors: { newPassword: ['Palavra-passe demasiado fraca.'] } },
      },
    });
    renderWithClient(<ResetPasswordPage token="token-sintetico-com-vinte-chars" />);
    fireEvent.change(screen.getByLabelText('Nova palavra-passe'), { target: { value: 'nova-sintetica-123' } });
    fireEvent.change(screen.getByLabelText('Repetir a nova'), { target: { value: 'nova-sintetica-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Definir palavra-passe' }));

    await screen.findByText('Palavra-passe demasiado fraca.', { selector: '.field-error' });
    await waitFor(() => expect(screen.getByLabelText('Nova palavra-passe').getAttribute('aria-invalid')).toBe('true'));
    const general = document.querySelector('.alert')?.textContent ?? '';
    expect(general).toBe('Dados inválidos.');
  });
});
