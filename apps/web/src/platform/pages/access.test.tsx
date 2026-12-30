// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AccessSection, type Member } from './AccessSection';
import { ChangePassword } from './ChangePassword';
import { ResetPasswordPage, resetTokenFromUrl } from './ResetPasswordPage';
import { mockApi, renderWithClient } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

const member = (over: Partial<Member>): Member => ({
  membershipId: 'm2',
  displayName: 'Par Ficticio',
  email: 'par@exemplo.local',
  role: 'MEMBER',
  readOnly: false,
  revokedAt: null,
  isMe: false,
  ...over,
});
const list = [
  member({ membershipId: 'm1', displayName: 'Eu Ficticio', role: 'OWNER', isMe: true }),
  member({}),
  member({ membershipId: 'm3', displayName: 'Antiga', revokedAt: '2026-11-01T00:00:00Z' }),
];

describe('AccessSection', () => {
  it('offers nothing to change on oneself, and only restore for withdrawn access', async () => {
    mockApi({ 'GET /members': { body: list } });
    renderWithClient(<AccessSection writable />);
    expect(await screen.findByText('Acesso total (administrador)')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retirar o acesso de Eu Ficticio' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Restaurar o acesso de Antiga' })).toBeTruthy();
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Permissão de Antiga' }).disabled).toBe(true);
  });

  it('changes the permission, and withdraws access only with a reason', async () => {
    const calls = mockApi({ 'GET /members': { body: list }, 'PATCH /members/m2': { body: {} }, 'POST /members/m2/revoke': { body: {} } });
    renderWithClient(<AccessSection writable />);
    fireEvent.change(await screen.findByRole('combobox', { name: 'Permissão de Par Ficticio' }), { target: { value: 'VIEWER' } });
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ role: 'VIEWER' }));
    fireEvent.click(screen.getByRole('button', { name: 'Retirar o acesso de Par Ficticio' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText<HTMLInputElement>('Motivo').required).toBe(true);
    expect(calls.some((c) => c.path.endsWith('/revoke'))).toBe(false);
    fireEvent.change(within(dialog).getByLabelText('Motivo'), { target: { value: 'já não ajuda' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retirar acesso' }));
    await waitFor(() => expect(calls.find((c) => c.path === '/members/m2/revoke')?.body).toEqual({ reason: 'já não ajuda' }));
  });

  it('gives the access back to the chosen person only', async () => {
    const calls = mockApi({ 'GET /members': { body: list }, 'POST /members/m3/restore': { body: {} } });
    renderWithClient(<AccessSection writable />);
    fireEvent.click(await screen.findByRole('button', { name: 'Restaurar o acesso de Antiga' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/members/m3/restore']));
  });

  it.each(['Retirar o acesso de Par Ficticio', 'Recuperar a palavra-passe de Par Ficticio'])(
    'changes nothing when the person gives up: %s',
    async (action) => {
      const calls = mockApi({ 'GET /members': { body: list } });
      renderWithClient(<AccessSection writable />);
      fireEvent.click(await screen.findByRole('button', { name: action }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Voltar' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(calls.some((c) => c.method !== 'GET')).toBe(false);
    },
  );

  it('keeps the withdrawal dialog and the reason open when the server refuses it (WEB-12-17)', async () => {
    mockApi({
      'GET /members': { body: list },
      'POST /members/m2/revoke': { status: 409, body: { type: 'x', title: 'Recusado fictício.', status: 409 } },
    });
    renderWithClient(<AccessSection writable />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retirar o acesso de Par Ficticio' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Motivo'), { target: { value: 'motivo escrito à mão' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retirar acesso' }));

    expect(await screen.findByText('Recusado fictício.')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Motivo').value).toBe('motivo escrito à mão');
  });

  it('creates a recovery link only after confirmation, and keeps the token in the fragment', async () => {
    const token = 't'.repeat(43);
    const calls = mockApi({
      'GET /members': { body: list },
      'POST /members/m2/password-reset': { status: 201, body: { token, expiresAt: '2026-11-26T18:00:00Z' } },
    });
    renderWithClient(<AccessSection writable />);
    fireEvent.click(await screen.findByRole('button', { name: 'Recuperar a palavra-passe de Par Ficticio' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Criar ligação' }));
    const field = await screen.findByLabelText<HTMLInputElement>('Ligação de recuperação');
    expect(field.value.endsWith(`/#recuperar=${token}`)).toBe(true);
  });
});

describe('passwords', () => {
  const fill = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label, { selector: 'input' }), { target: { value } });

  it('sends nothing while the two new passwords differ', async () => {
    const calls = mockApi({ 'POST /auth/password': { body: { otherSessionsEnded: 2 } } });
    renderWithClient(<ChangePassword />);
    fill('Palavra-passe atual', 'dummy-atual-atual');
    fill('Nova palavra-passe', 'dummy-nova-palavra-passe');
    fill('Repetir a nova', 'dummy-outra-diferente');
    fireEvent.click(screen.getByRole('button', { name: 'Mudar palavra-passe' }));
    expect((await screen.findByRole('alert')).textContent).toContain('não são iguais');
    expect(calls).toHaveLength(0);
    fill('Repetir a nova', 'dummy-nova-palavra-passe');
    fireEvent.click(screen.getByRole('button', { name: 'Mudar palavra-passe' }));
    expect(await screen.findByText(/Outras sessões terminadas: 2/)).toBeTruthy();
  });

  it('reads the recovery token only from the fragment and sends it in the body', async () => {
    const token = 'a'.repeat(43);
    window.location.hash = `#recuperar=${token}`;
    expect(resetTokenFromUrl()).toBe(token);
    const calls = mockApi({ 'POST /auth/password-reset': { body: { reset: true } } });
    renderWithClient(<ResetPasswordPage token={token} />);
    fill('Nova palavra-passe', 'dummy-nova-palavra-passe');
    fill('Repetir a nova', 'dummy-nova-palavra-passe');
    fireEvent.click(screen.getByRole('button', { name: 'Definir palavra-passe' }));
    expect(await screen.findByText(/Todas as sessões anteriores terminaram/)).toBeTruthy();
    expect(calls.map((c) => c.path)).toEqual(['/auth/password-reset']);
    expect(calls[0]!.body).toEqual({ token, newPassword: 'dummy-nova-palavra-passe' });
    expect(window.location.hash).toBe('');
  });
});
