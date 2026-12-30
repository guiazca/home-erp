// @vitest-environment jsdom
// Regression tests for the senior review findings WEB-13-02, 13-03, 13-06 and 13-08 (backup screen).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { BackupPage } from './BackupPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const STATUS = {
  config: {
    destinationId: 'default',
    schedule: { kind: 'off', hour: 3, minute: 0, weekday: 0 },
    retention: { keepLast: 14 },
    nextRun: null,
  },
  destinations: [{ id: 'default', ok: true, problem: null, freeBytes: 2048, totalBytes: 4096 }],
  running: null,
  maintenance: null,
  timezone: 'Europe/Lisbon',
  appVersion: '0.4.0',
};

const set = (name: string, extra: Record<string, unknown> = {}) => ({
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
  ...extra,
});

const open = (
  routes: Record<string, unknown> = {},
  { status = STATUS, sets = [] }: { status?: unknown; sets?: unknown[] } = {},
): FetchCall[] => {
  const calls = mockApi({
    'GET /backup/status': { body: status },
    'GET /backup/backups': { body: sets },
    'GET /backup/jobs': { body: [] },
    ...routes,
  });
  renderWithClient(<BackupPage me={ME} />);
  return calls;
};

const NAME = 'home-erp-20261127T030000Z';

async function openRestoreForm(name = NAME) {
  const row = (await screen.findAllByText(name))[0]!.closest('tr') as HTMLTableRowElement;
  fireEvent.click(within(row).getByRole('button', { name: 'Restaurar…' }));
}

function fillRestore(name = NAME) {
  fireEvent.change(document.getElementById('rs-confirm')!, { target: { value: `RESTAURAR ${name}` } });
  fireEvent.change(screen.getByLabelText('A sua palavra-passe'), { target: { value: 'senha-teste' } });
}

/** True when the page would ask before leaving: a `beforeunload` that is cancelled. */
function pageIsDirty(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('backup screen: review regressions', () => {
  it('WEB-13-02: a restore refused with a catalog code shows the catalog text, not the raw detail', async () => {
    open(
      {
        [`POST /backup/backups/${NAME}/restore`]: {
          status: 400,
          body: { title: 'Pedido inválido', detail: 'Detalhe bruto do servidor.', messageCode: 'BACKUP_PASSWORD_WRONG', status: 400 },
        },
      },
      { sets: [set(NAME)] },
    );
    await openRestoreForm();
    fillRestore();
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar este backup' }));

    expect(await screen.findByText('Palavra-passe incorreta.')).toBeTruthy();
    expect(screen.queryByText('Detalhe bruto do servidor.')).toBeNull();
  });

  it('WEB-13-03: "Fazer backup agora" follows the saved destination, not an unsaved choice in the form', async () => {
    open(
      {},
      {
        status: {
          ...STATUS,
          destinations: [
            { id: 'default', ok: true, problem: null, freeBytes: 2048, totalBytes: 4096 },
            { id: 'other', ok: false, problem: 'montagem em falta', freeBytes: null, totalBytes: null },
          ],
        },
      },
    );
    const select = await screen.findByLabelText<HTMLSelectElement>('Destino no servidor');
    fireEvent.change(select, { target: { value: 'other' } });

    expect(select.value).toBe('other');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Fazer backup agora' }).disabled).toBe(false);
  });

  it('WEB-13-06: cancelling the restore form leaves the page clean, so no unsaved-changes prompt remains', async () => {
    open({}, { sets: [set(NAME)] });
    await openRestoreForm();
    fillRestore();
    expect(pageIsDirty()).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('heading', { name: `Restaurar ${NAME}` })).toBeNull();
    expect(pageIsDirty()).toBe(false);
  });

  it('WEB-13-08: a restore is not enabled while a version acknowledgement shown for this backup is unchecked', async () => {
    const calls = open(
      { [`POST /backup/backups/${NAME}/restore`]: { status: 202, body: { id: 'j1' } } },
      {
        sets: [set(NAME, { appVersion: '0.5.0' })],
      },
    );
    await openRestoreForm();
    fillRestore();

    const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Restaurar este backup' });
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST' && c.path.endsWith('/restore'))).toHaveLength(1));
    expect(calls.find((c) => c.method === 'POST' && c.path.endsWith('/restore'))?.body).toMatchObject({
      acknowledge: ['newer-version'],
    });
  });

  it('a backup without compatibility data needs its own acknowledgement, which reaches the server', async () => {
    const calls = open(
      { [`POST /backup/backups/${NAME}/restore`]: { status: 202, body: { id: 'j1' } } },
      { sets: [set(NAME, { legacy: true, appVersion: null })] },
    );
    await openRestoreForm();
    fillRestore();

    const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Restaurar este backup' });
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /anterior à 0\.2\.0/ }));
    for (const other of screen.getAllByRole<HTMLInputElement>('checkbox').filter((box) => !box.checked)) {
      expect(submit.disabled).toBe(true);
      fireEvent.click(other);
    }
    fireEvent.click(submit);
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/restore'))).toBe(true));
    const { acknowledge } = calls.find((c) => c.path.endsWith('/restore'))?.body as { acknowledge: string[] };
    expect(acknowledge).toContain('legacy');
  });

  it('WEB-13-09: the raw error of a failed operation is not shown; a fixed catalog text says it failed', async () => {
    const raw = '/srv/backups/segredo-interno: falha do contentor backup-agent';
    mockApi({
      'GET /backup/status': { body: STATUS },
      'GET /backup/backups': { body: [] },
      'GET /backup/jobs': {
        body: [
          {
            id: 'j9',
            kind: 'backup',
            trigger: 'manual',
            status: 'failed',
            phase: null,
            startedAt: '2026-11-27T03:00:00Z',
            finishedAt: '2026-11-27T03:01:00Z',
            destinationId: 'default',
            backupName: null,
            sizeBytes: null,
            error: raw,
          },
        ],
      },
    });
    renderWithClient(<BackupPage me={ME} />);

    expect(await screen.findByText('A operação falhou. Consulte o registo no servidor.')).toBeTruthy();
    expect(screen.queryByText(new RegExp('segredo-interno'))).toBeNull();
  });

  it('WEB-13-09: the maintenance notice does not repeat the raw error of the operation that needs attention', async () => {
    const raw = 'erro bruto: /var/lib/containers/segredo';
    cleanup();
    mockApi({
      'GET /backup/status': { body: { ...STATUS, maintenance: { phase: 'restauro' } } },
      'GET /backup/backups': { body: [] },
      'GET /backup/jobs': {
        body: [
          {
            id: 'j8',
            kind: 'restore',
            trigger: 'manual',
            status: 'needs_attention',
            phase: null,
            startedAt: '2026-11-27T03:00:00Z',
            finishedAt: null,
            destinationId: 'default',
            backupName: null,
            sizeBytes: null,
            error: raw,
          },
        ],
      },
    });
    renderWithClient(<BackupPage me={ME} />);

    expect(await screen.findByText(/Siga o procedimento/)).toBeTruthy();
    expect(screen.queryByText(new RegExp('segredo'))).toBeNull();
  });
});
