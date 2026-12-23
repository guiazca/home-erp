// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { AccessSection, type Member } from './AccessSection';
import { mockApi, renderWithClient } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const member: Member = {
  membershipId: 'm2',
  displayName: 'Par Ficticio',
  email: 'par@exemplo.local',
  role: 'MEMBER',
  readOnly: false,
  revokedAt: null,
  isMe: false,
};

describe('AccessSection for a read-only viewer (UI-RO-01, #152)', () => {
  it('shows the permission as text, without the change or withdraw actions', async () => {
    mockApi({ 'GET /members': { body: [member] } });
    renderWithClient(<AccessSection writable={false} />);
    expect(await screen.findByText('Par Ficticio')).toBeTruthy();
    expect(screen.queryByLabelText('Permissão de Par Ficticio')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retirar o acesso de Par Ficticio' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Recuperar a palavra-passe de Par Ficticio' })).toBeNull();
  });
});
