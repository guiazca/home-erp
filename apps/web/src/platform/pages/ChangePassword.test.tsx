// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ChangePassword } from './ChangePassword';
import { mockApi, renderWithClient } from '../../test-utils';

afterEach(() => cleanup());

describe('ChangePassword shows each server message next to its field (#153)', () => {
  it('marks the new password field and shows the message there', async () => {
    mockApi({
      'POST /auth/password': {
        status: 400,
        body: { title: 'Dados inválidos.', status: 400, errors: { newPassword: ['Palavra-passe demasiado fraca.'] } },
      },
    });
    renderWithClient(<ChangePassword />);
    fireEvent.change(screen.getByLabelText('Palavra-passe atual'), { target: { value: 'atual-sintetica-1' } });
    fireEvent.change(screen.getByLabelText('Nova palavra-passe'), { target: { value: 'nova-sintetica-123' } });
    fireEvent.change(screen.getByLabelText('Repetir a nova'), { target: { value: 'nova-sintetica-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mudar palavra-passe' }));

    await screen.findByText('Palavra-passe demasiado fraca.', { selector: '.field-error' });
    await waitFor(() => expect(screen.getByLabelText('Nova palavra-passe').getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByLabelText('Palavra-passe atual').getAttribute('aria-invalid')).toBeNull();
  });
});

describe('ChangePassword mismatch message follows the fields (WEB-13-15)', () => {
  it('clears the mismatch once the two new passwords agree', async () => {
    mockApi({});
    renderWithClient(<ChangePassword />);
    fireEvent.change(screen.getByLabelText('Palavra-passe atual'), { target: { value: 'atual-sintetica-1' } });
    fireEvent.change(screen.getByLabelText('Nova palavra-passe'), { target: { value: 'nova-sintetica-123' } });
    fireEvent.change(screen.getByLabelText('Repetir a nova'), { target: { value: 'outra-sintetica-456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mudar palavra-passe' }));
    await screen.findByText('As duas palavras-passe novas não são iguais.');

    fireEvent.change(screen.getByLabelText('Repetir a nova'), { target: { value: 'nova-sintetica-123' } });
    await waitFor(() => expect(screen.queryByText('As duas palavras-passe novas não são iguais.')).toBeNull());
  });
});
