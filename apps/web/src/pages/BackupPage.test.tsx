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

const open = (sets: unknown[], jobs: unknown[] = []) => {
  mockApi({
    'GET /backup/status': { body: { config: { destinationId: 'default', schedule: { kind: 'off', hour: 3, minute: 0, weekday: 0 }, retention: { keepLast: 14 }, nextRun: null }, destinations: [{ id: 'default', ok: true }], running: null, maintenance: null, timezone: 'Europe/Lisbon', appVersion: '0.4.0' } },
    'GET /backup/backups': { body: sets },
    'GET /backup/jobs': { body: jobs },
  });
  renderWithClient(
    <MemoryRouter>
      <BackupPage me={ME} />
    </MemoryRouter>,
  );
};

// The set table comes before the history, which may repeat the name.
const rowOf = async (name: string) => (await screen.findAllByText(name))[0]!.closest('tr') as HTMLTableRowElement;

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

  it('is marked in the operation history too, whatever the operation reported', async () => {
    const damaged = 'home-erp-prerestore-20261127T030000Z';
    const healthy = 'home-erp-20261126T030000Z';
    const job = (id: string, backupName: string) => ({
      id, kind: 'verify', trigger: 'manual', status: 'succeeded', phase: null, startedAt: '2026-11-27T03:20:00Z',
      finishedAt: '2026-11-27T03:20:01Z', destinationId: 'default', backupName, sizeBytes: null, error: null,
    });
    open([set(damaged, { originalsDamaged: 1 }), set(healthy, {})], [job('a', damaged), job('b', healthy)]);
    await screen.findByRole('heading', { name: 'Histórico de operações' });
    const history = async (name: string) => {
      await vi.waitFor(() => expect(screen.getAllByText(name)).toHaveLength(2));
      return screen.getAllByText(name)[1]!.closest('tr') as HTMLTableRowElement;
    };
    expect(within(await history(damaged)).getByText('Conjunto incompleto: não restaurável')).toBeTruthy();
    expect(within(await history(healthy)).queryByText(/não restaurável/)).toBeNull();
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

describe('the date column of the backup list (UI-026)', () => {
  it('does not announce UTC over a time shown in the browser’s own zone', async () => {
    const name = 'home-erp-20261126T023000Z';
    open([set(name, { createdAt: '2026-11-26T02:30:00Z' })]);
    const table = (await rowOf(name)).closest('table') as HTMLTableElement;
    expect(within(table).getAllByRole('columnheader')[0]!.textContent).toBe('Data');
  });
});
