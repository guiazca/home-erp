// @vitest-environment jsdom
import { cleanup, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackupPage } from './BackupPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const set = (name: string, extra: Record<string, unknown>) => ({
  name, kind: name.includes('prerestore') ? 'prerestore' : 'scheduled-or-manual', createdAt: '2026-11-27T03:00:00Z', sizeBytes: 10,
  complete: true, appVersion: '0.4.0', legacy: false, schemaLatest: 'x', originalsDamaged: 0, rehearsedAt: null,
  retentionCandidate: false, lastVerify: null, ...extra,
});

const open = (sets: unknown[]) => {
  mockApi({
    'GET /backup/status': { body: { config: { destinationId: 'default', schedule: { kind: 'off', hour: 3, minute: 0, weekday: 0 }, retention: { keepLast: 14 }, nextRun: null }, destinations: [{ id: 'default', ok: true }], running: null, maintenance: null, timezone: 'Europe/Lisbon', appVersion: '0.4.0' } },
    'GET /backup/backups': { body: sets },
    'GET /backup/jobs': { body: [] },
  });
  renderWithClient(
    <MemoryRouter>
      <BackupPage me={ME} />
    </MemoryRouter>,
  );
};

const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr') as HTMLTableRowElement;

describe('a safety backup of a damaged state', () => {
  it('is not offered as a restorable backup, even when it passed "Verify"', async () => {
    const name = 'home-erp-prerestore-20261127T030000Z';
    open([set(name, { originalsDamaged: 2, lastVerify: { at: '2026-11-27T03:10:00Z', ok: true } })]);
    const row = await rowOf(name);
    expect(within(row).getByText('Incompleto: não restaurável')).toBeTruthy();
    expect(within(row).getByText(/2 ficheiros originais em falta ou alterados/)).toBeTruthy();
    expect(within(row).queryByText('Íntegro')).toBeNull();
    expect(within(row).getByRole('button', { name: 'Restaurar…' }).hasAttribute('disabled')).toBe(true);
  });

  it('agrees in number when a single original is damaged', async () => {
    const name = 'home-erp-prerestore-20261127T030000Z';
    open([set(name, { originalsDamaged: 1 })]);
    const row = await rowOf(name);
    expect(within(row).getByText(/^1 ficheiro original em falta ou alterado quando foi feito\./)).toBeTruthy();
  });

  it('does not change how an undamaged backup is shown', async () => {
    const name = 'home-erp-20261127T030000Z';
    open([set(name, { lastVerify: { at: '2026-11-27T03:10:00Z', ok: true } })]);
    const row = await rowOf(name);
    expect(within(row).getByText('Íntegro')).toBeTruthy();
    expect(within(row).queryByText(/não restaurável/)).toBeNull();
    expect(within(row).getByRole('button', { name: 'Restaurar…' }).hasAttribute('disabled')).toBe(false);
  });
});
