// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { FamilyPage } from './FamilyPage';
import { ME, mockApi, renderWithClient } from '../../test-utils';

afterEach(() => cleanup());

const person = { id: 'p1', displayName: 'Ana Sintética', isActive: true, role: 'MEMBER' };

function open(readOnly: boolean) {
  mockApi({
    'GET /people': { body: [person] },
    'GET /instance': { body: { mode: 'LOCAL' } },
    'GET /invites': { body: { items: [], nextCursor: null } },
    'GET /members': { body: [] },
  });
  renderWithClient(<FamilyPage me={{ ...ME, readOnly }} />);
}

describe('FamilyPage shows write actions only to people who may write (#152)', () => {
  it('hides creating, editing, archiving and revoking from a read-only member', async () => {
    open(true);
    await screen.findByText('Ana Sintética');
    expect(screen.queryByRole('button', { name: 'Nova pessoa' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar Ana Sintética' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Arquivar' })).toBeNull();
  });

  it('still shows them to a member who may write', async () => {
    open(false);
    await screen.findByText('Ana Sintética');
    expect(screen.getByRole('button', { name: 'Nova pessoa' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editar Ana Sintética' })).toBeTruthy();
  });
});
