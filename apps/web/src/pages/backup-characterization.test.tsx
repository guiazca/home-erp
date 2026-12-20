// @vitest-environment jsdom
// Characterisation tests: they pin what the backup screen does today, so that
// splitting BackupPage into smaller components cannot change it unnoticed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { BackupPage } from './BackupPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../test-utils';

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

const JOB = {
  id: 'j1',
  kind: 'backup',
  trigger: 'schedule',
  status: 'succeeded',
  phase: null,
  startedAt: '2026-11-27T03:00:00Z',
  finishedAt: '2026-11-27T03:01:00Z',
  destinationId: 'default',
  backupName: null,
  sizeBytes: 2048,
  error: null,
};

const open = (
  routes: Record<string, unknown> = {},
  { status = STATUS, sets = [], jobs = [] }: { status?: unknown; sets?: unknown[]; jobs?: unknown[] } = {},
) => {
  const calls = mockApi({
    'GET /backup/status': { body: status },
    'GET /backup/backups': { body: sets },
    'GET /backup/jobs': { body: jobs },
    ...routes,
  });
  renderWithClient(<BackupPage me={ME} />);
  return calls;
};

const find = (calls: FetchCall[], method: string, path: string) => calls.filter((c) => c.method === method && c.path === path);

describe('backup screen: running a backup and the schedule form', () => {
  it('starts a backup now with a POST to the backups list', async () => {
    const calls = open({ 'POST /backup/backups': { status: 202, body: { id: 'j2' } } });
    fireEvent.click(await screen.findByRole('button', { name: 'Fazer backup agora' }));
    await waitFor(() => expect(find(calls, 'POST', '/backup/backups')).toHaveLength(1));
  });

  it('says there are no automatic backups while the schedule is off, and shows the destination room', async () => {
    open();
    expect(await screen.findByText(/^Sem backups automáticos\./)).toBeTruthy();
    expect(screen.getByText(/Destino utilizável — 2,0 KB livres de 4,0 KB\./)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Guardar' }).disabled).toBe(true);
  });

  it('names an unavailable destination and disables "Fazer backup agora"', async () => {
    open(
      {},
      {
        status: {
          ...STATUS,
          destinations: [{ id: 'default', ok: false, problem: 'montagem em falta', freeBytes: null, totalBytes: null }],
        },
      },
    );
    expect(await screen.findByText('Destino indisponível: montagem em falta')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Fazer backup agora' }).disabled).toBe(true);
  });

  it('shows the weekday only for a weekly schedule and the time for any schedule but off', async () => {
    open();
    await screen.findByLabelText('Backups automáticos');
    expect(screen.queryByLabelText('Dia da semana')).toBeNull();
    expect(screen.queryByLabelText(/Hora/)).toBeNull();

    fireEvent.change(screen.getByLabelText('Backups automáticos'), { target: { value: 'daily' } });
    expect(screen.queryByLabelText('Dia da semana')).toBeNull();
    expect(screen.getByLabelText(/Hora \(Europe\/Lisbon\)/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Backups automáticos'), { target: { value: 'weekly' } });
    expect(screen.getByLabelText('Dia da semana')).toBeTruthy();
  });

  it('saves the schedule with the weekday, hour, minute and retention as typed', async () => {
    const calls = open({ 'PUT /backup/config': { body: {} } });
    fireEvent.change(await screen.findByLabelText('Backups automáticos'), { target: { value: 'weekly' } });
    fireEvent.change(screen.getByLabelText('Dia da semana'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText(/Hora/), { target: { value: '04:30' } });
    fireEvent.change(screen.getByLabelText('Retenção (backups a manter)'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(find(calls, 'PUT', '/backup/config')).toHaveLength(1));
    expect(find(calls, 'PUT', '/backup/config')[0]!.body).toEqual({
      destinationId: 'default',
      schedule: { kind: 'weekly', hour: 4, minute: 30, weekday: 2 },
      retention: { keepLast: 7 },
    });
    expect(await screen.findByText('Guardado.')).toBeTruthy();
  });

  it('shows the problem when the schedule cannot be saved', async () => {
    open({ 'PUT /backup/config': { status: 400, body: { title: 'Configuração inválida', status: 400 } } });
    fireEvent.change(await screen.findByLabelText('Retenção (backups a manter)'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Configuração inválida')).toBeTruthy();
  });

  it('says that a maintenance window is in progress, with the phase', async () => {
    open({}, { status: { ...STATUS, maintenance: { phase: 'restauro' } } });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Sistema em manutenção — escritas bloqueadas (restauro).');
    expect(alert.textContent).toContain('A operação está em curso.');
  });
});

describe('backup screen: the list of backups', () => {
  it('marks an incomplete set, a corrupted one, an unverified one, a legacy one and a retention candidate', async () => {
    open(
      {},
      {
        sets: [
          set('home-erp-a', { complete: false }),
          set('home-erp-b', { lastVerify: { at: '2026-11-27T03:10:00Z', ok: false } }),
          set('home-erp-c', {}),
          set('home-erp-d', { legacy: true, retentionCandidate: true }),
          set('home-erp-prerestore-e', { kind: 'prerestore' }),
        ],
      },
    );
    const rowOf = async (name: string) => (await screen.findAllByText(name))[0]!.closest('tr') as HTMLTableRowElement;

    expect(within(await rowOf('home-erp-a')).getByText('Incompleto')).toBeTruthy();
    expect(within(await rowOf('home-erp-b')).getByText('Corrompido')).toBeTruthy();
    expect(within(await rowOf('home-erp-c')).getByText('Por verificar')).toBeTruthy();
    const legacy = await rowOf('home-erp-d');
    expect(within(legacy).getByText('Antigo: sem metadados de compatibilidade')).toBeTruthy();
    expect(within(legacy).getByText('Será apagado pela retenção')).toBeTruthy();
    expect(within(await rowOf('home-erp-prerestore-e')).getByText('Segurança pré-restauro')).toBeTruthy();
  });

  it('verifies and rehearses a set with an empty-body POST to that set', async () => {
    const name = 'home-erp-20261127T030000Z';
    const calls = open(
      {
        [`POST /backup/backups/${name}/verify`]: { body: {} },
        [`POST /backup/backups/${name}/rehearse`]: { body: {} },
      },
      { sets: [set(name)] },
    );
    const row = (await screen.findAllByText(name))[0]!.closest('tr') as HTMLTableRowElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Verificar' }));
    await waitFor(() => expect(find(calls, 'POST', `/backup/backups/${name}/verify`)).toHaveLength(1));
    expect(find(calls, 'POST', `/backup/backups/${name}/verify`)[0]!.body).toEqual({});

    fireEvent.click(within(row).getByRole('button', { name: 'Ensaiar restauro' }));
    await waitFor(() => expect(find(calls, 'POST', `/backup/backups/${name}/rehearse`)).toHaveLength(1));
  });

  it('opens the restore form for the chosen set and closes it with Cancelar, without sending anything', async () => {
    const name = 'home-erp-20261127T030000Z';
    const calls = open({}, { sets: [set(name)] });
    const row = (await screen.findAllByText(name))[0]!.closest('tr') as HTMLTableRowElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Restaurar…' }));

    expect(screen.getByRole('heading', { name: `Restaurar ${name}` })).toBeTruthy();
    const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Restaurar este backup' });
    expect(submit.disabled).toBe(true);

    fireEvent.change(document.getElementById('rs-confirm')!, { target: { value: `RESTAURAR ${name}` } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('A sua palavra-passe'), { target: { value: 'senha-teste' } });
    expect(submit.disabled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('heading', { name: `Restaurar ${name}` })).toBeNull();
    expect(find(calls, 'POST', `/backup/backups/${name}/restore`)).toHaveLength(0);
  });

  it('sends the restore with no acknowledgement when the version is a plain SemVer match', async () => {
    const name = 'home-erp-20261127T030000Z';
    const calls = open({ [`POST /backup/backups/${name}/restore`]: { status: 202, body: { id: 'j1' } } }, { sets: [set(name)] });
    const row = (await screen.findAllByText(name))[0]!.closest('tr') as HTMLTableRowElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Restaurar…' }));
    fireEvent.change(document.getElementById('rs-confirm')!, { target: { value: `RESTAURAR ${name}` } });
    fireEvent.change(screen.getByLabelText('A sua palavra-passe'), { target: { value: 'senha-teste' } });
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar este backup' }));

    await waitFor(() => expect(find(calls, 'POST', `/backup/backups/${name}/restore`)).toHaveLength(1));
    expect(find(calls, 'POST', `/backup/backups/${name}/restore`)[0]!.body).toEqual({
      confirm: `RESTAURAR ${name}`,
      password: 'senha-teste',
      acknowledge: [],
    });
  });
});

describe('backup screen: the operation history', () => {
  it('names the operation, marks a scheduled one and shows the status label', async () => {
    open({}, { jobs: [JOB, { ...JOB, id: 'j2', kind: 'rehearse', trigger: 'manual', status: 'interrupted' }] });
    expect(await screen.findByText('(agendado)')).toBeTruthy();
    expect(screen.getByText('Concluído')).toBeTruthy();
    expect(screen.getByText('Ensaio de restauro')).toBeTruthy();
    expect(screen.getByText('Interrompido')).toBeTruthy();
  });

  it('opens the log of an operation and closes it again', async () => {
    open(
      { 'GET /backup/jobs/j1': { body: { ...JOB, log: 'linha de registo 1' } } },
      { jobs: [JOB] },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Ver registo' }));
    expect(await screen.findByText('linha de registo 1')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Fechar registo' }));
    expect(screen.queryByText('linha de registo 1')).toBeNull();
    expect(screen.getByRole('button', { name: 'Ver registo' })).toBeTruthy();
  });

  it('says there is no log when the operation has none', async () => {
    open({ 'GET /backup/jobs/j1': { body: { ...JOB, log: '' } } }, { jobs: [JOB] });
    fireEvent.click(await screen.findByRole('button', { name: 'Ver registo' }));
    expect(await screen.findByText('Sem registo.')).toBeTruthy();
  });
});
