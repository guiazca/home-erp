// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackupPage } from './BackupPage';
import { ME, mockApi, renderWithClient } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READER = { ...ME, role: 'VIEWER', readOnly: true };
const set = {
  name: 'home-erp-20261127T030000Z',
  kind: 'scheduled-or-manual',
  createdAt: '2026-11-27T03:00:00Z',
  sizeBytes: 10,
  complete: true,
  appVersion: '0.4.0',
  legacy: false,
  schemaLatest: 'x',
  originalsDamaged: 0,
  rehearsedAt: null,
  retentionCandidate: false,
  lastVerify: null,
};

function open(me: typeof ME) {
  mockApi({
    'GET /backup/status': {
      body: {
        config: {
          destinationId: 'default',
          schedule: { kind: 'off', hour: 3, minute: 0, weekday: 0 },
          retention: { keepLast: 14 },
          nextRun: null,
        },
        destinations: [{ id: 'default', ok: true }],
        running: null,
        maintenance: null,
        timezone: 'Europe/Lisbon',
        appVersion: '0.4.0',
      },
    },
    'GET /backup/backups': { body: [set] },
    'GET /backup/jobs': { body: [] },
  });
  renderWithClient(<BackupPage me={me} />);
}

describe('BackupPage for a read-only member (UI-RO-01, #152)', () => {
  it('lists the backups without the backup, verify, rehearse or restore actions', async () => {
    open(READER);
    expect((await screen.findAllByText('home-erp-20261127T030000Z')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Fazer backup agora' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Verificar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ensaiar restauro' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Restaurar/ })).toBeNull();
  });

  it('keeps the actions for a member who can write', async () => {
    open(ME);
    expect(await screen.findByRole('button', { name: 'Fazer backup agora' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Verificar' })).toBeTruthy();
  });
});
