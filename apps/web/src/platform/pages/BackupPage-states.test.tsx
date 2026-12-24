// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { BackupPage } from './BackupPage';
import { ME, mockApi, renderWithClient } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FAILED = (status: number, detail: string) => ({ status, body: { type: 'x', title: 'Falha', status, detail } });

const set = (name: string) => ({
  name,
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
});

const idle = {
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
};

const routes = (over: Record<string, unknown> = {}) => ({
  'GET /backup/status': { body: idle },
  'GET /backup/backups': { body: [set('home-erp-scheduled-or-manual-20261127T030000Z')] },
  'GET /backup/jobs': { body: [] },
  ...over,
});

describe('backup screen: a status that cannot be read says why', () => {
  it('tells a member without rights that only the instance administrator can manage backups', async () => {
    mockApi(routes({ 'GET /backup/status': FAILED(403, 'Sem permissão.') }));
    renderWithClient(<BackupPage me={ME} />);

    expect(
      await screen.findByText('Apenas o administrador da instância (o primeiro utilizador registado) pode gerir os backups.'),
    ).toBeTruthy();
    expect(screen.queryByText(/contentor/)).toBeNull();
  });

  it('shows the server reason and where the backup agent should be running', async () => {
    mockApi(routes({ 'GET /backup/status': FAILED(500, 'Serviço parado fictício.') }));
    renderWithClient(<BackupPage me={ME} />);

    expect(await screen.findByText('Serviço parado fictício.')).toBeTruthy();
    expect(screen.getByText(/backup-agent/)).toBeTruthy();
  });
});

describe('backup screen: a running backup shows its phase', () => {
  it('shows «Em curso» with the phase the agent reports', async () => {
    mockApi(
      routes({
        'GET /backup/status': {
          body: {
            ...idle,
            running: {
              id: 'j1',
              kind: 'backup',
              trigger: 'manual',
              status: 'running',
              phase: 'a copiar',
              startedAt: '2026-12-13T10:00:00Z',
              finishedAt: null,
              destinationId: 'default',
              backupName: null,
              sizeBytes: null,
              error: null,
            },
          },
        },
      }),
    );
    renderWithClient(<BackupPage me={ME} />);

    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('Em curso');
    expect(status.textContent).toContain('a copiar');
  });
});

describe('backup screen: an action that fails says why, next to the action', () => {
  it('shows the server reason when a backup cannot be started now', async () => {
    mockApi(routes({ 'POST /backup/backups': FAILED(500, 'Disco cheio fictício.') }));
    renderWithClient(<BackupPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Fazer backup agora' }));

    expect(await screen.findByText('Disco cheio fictício.')).toBeTruthy();
  });

  it('shows the server reason when verifying a set fails', async () => {
    mockApi(
      routes({ 'POST /backup/backups/home-erp-scheduled-or-manual-20261127T030000Z/verify': FAILED(500, 'Ficheiro ilegível fictício.') }),
    );
    renderWithClient(<BackupPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Verificar' }));

    await waitFor(() => expect(screen.getByText('Ficheiro ilegível fictício.')).toBeTruthy());
  });
});
