// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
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

const open = (sets: unknown[], jobs: unknown[] = [], extra: Parameters<typeof mockApi>[0] = {}) => {
  const calls = mockApi({
    ...extra,
    'GET /backup/status': { body: { config: { destinationId: 'default', schedule: { kind: 'off', hour: 3, minute: 0, weekday: 0 }, retention: { keepLast: 14 }, nextRun: null }, destinations: [{ id: 'default', ok: true }], running: null, maintenance: null, timezone: 'Europe/Lisbon', appVersion: '0.4.0' } },
    'GET /backup/backups': { body: sets },
    'GET /backup/jobs': { body: jobs },
  });
  renderWithClient(
    <MemoryRouter>
      <BackupPage me={ME} />
    </MemoryRouter>,
  );
  return calls;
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

describe('restauro de uma versão que não é SemVer (BKP-017)', () => {
  const odd = 'home-erp-20261126T030000Z';
  const other = 'home-erp-20261125T030000Z';
  const restoreRoute = (name: string) => ({ [`POST /backup/backups/${name}/restore`]: { status: 202, body: { id: 'j1' } } });
  const openRestore = async (name: string) => {
    fireEvent.click(within(await rowOf(name)).getByRole('button', { name: 'Restaurar…' }));
  };
  const ack = () => screen.getByRole('checkbox', { name: /Reconheço que a compatibilidade/ });

  it('mostra um alerta claro e não deixa restaurar sem o reconhecimento explícito', async () => {
    open([set(odd, { appVersion: 'stable' })], [], restoreRoute(odd));
    await openRestore(odd);
    expect(screen.getByText(/Não foi possível determinar a compatibilidade das versões/)).toBeTruthy();
    fireEvent.change(document.getElementById('rs-confirm')!, { target: { value: `RESTAURAR ${odd}` } });
    fireEvent.change(screen.getByLabelText('A sua palavra-passe'), { target: { value: 'senha-teste' } });
    const submit = screen.getByRole('button', { name: 'Restaurar este backup' });
    expect(submit.hasAttribute('disabled')).toBe(true);
    fireEvent.click(ack());
    expect(submit.hasAttribute('disabled')).toBe(false);
  });

  it('envia só o reconhecimento de versão, para o backup selecionado', async () => {
    const calls = open([set(odd, { appVersion: 'stable' })], [], restoreRoute(odd));
    await openRestore(odd);
    fireEvent.change(document.getElementById('rs-confirm')!, { target: { value: `RESTAURAR ${odd}` } });
    fireEvent.change(screen.getByLabelText('A sua palavra-passe'), { target: { value: 'senha-teste' } });
    fireEvent.click(ack());
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar este backup' }));
    await vi.waitFor(() => expect(calls.some((c) => c.path === `/backup/backups/${odd}/restore`)).toBe(true));
    const sent = calls.find((c) => c.path === `/backup/backups/${odd}/restore`)!;
    expect(sent.body).toEqual({ confirm: `RESTAURAR ${odd}`, password: 'senha-teste', acknowledge: ['unverified-version'] });
  });

  it('invalida o reconhecimento quando se escolhe outro backup', async () => {
    open([set(odd, { appVersion: 'stable' }), set(other, {})]);
    await openRestore(odd);
    fireEvent.click(ack());
    expect((ack() as HTMLInputElement).checked).toBe(true);
    await openRestore(other);
    expect(screen.queryByText(/Não foi possível determinar a compatibilidade das versões/)).toBeNull();
    await openRestore(odd);
    expect((ack() as HTMLInputElement).checked).toBe(false);
  });

  it('uma versão SemVer válida não mostra o alerta de versão não comparável', async () => {
    open([set(other, { appVersion: '0.3.0' })]);
    await openRestore(other);
    expect(screen.queryByText(/Não foi possível determinar a compatibilidade das versões/)).toBeNull();
    expect(screen.getByRole('checkbox', { name: /Foi criado pela versão 0\.3\.0/ })).toBeTruthy();
  });
});

describe('tamanhos com decimal português (UI-020)', () => {
  it('mostra 1,5 KB e não 1.5 KB na lista de cópias', async () => {
    open([set('tamanho-decimal', { sizeBytes: 1536 })]);
    const row = await rowOf('tamanho-decimal');
    expect(row.textContent).toContain('1,5 KB');
    expect(row.textContent).not.toContain('1.5 KB');
  });
});

// UI-033 (UX-A5): when a backup job ends, the list of backups is refreshed without reloading the page.
describe('the backup list after a job ends (UI-033)', () => {
  it('shows the new backup once the running job has finished', async () => {
    let running = true;
    const idle = { config: { destinationId: 'default', schedule: { kind: 'off', hour: 3, minute: 0, weekday: 0 }, retention: { keepLast: 14 }, nextRun: null }, destinations: [{ id: 'default', ok: true }], maintenance: null, timezone: 'Europe/Lisbon', appVersion: '0.4.0' };
    const job = { id: 'j1', kind: 'backup', trigger: 'manual', status: 'running', phase: 'a copiar', startedAt: '2026-12-13T10:00:00Z', finishedAt: null, destinationId: 'default', backupName: null, sizeBytes: null, error: null };
    mockApi({
      'GET /backup/status': () => ({ body: { ...idle, running: running ? job : null } }),
      'GET /backup/backups': () => ({ body: running ? [] : [set('home-erp-scheduled-or-manual-20261213T100000Z', {})] }),
      'GET /backup/jobs': () => ({ body: [] }),
    });
    renderWithClient(
      <MemoryRouter>
        <BackupPage me={ME} />
      </MemoryRouter>,
    );
    await screen.findByText('Em curso', {}, { timeout: 3000 });
    running = false;
    expect(await screen.findByText('home-erp-scheduled-or-manual-20261213T100000Z', {}, { timeout: 8000 })).toBeTruthy();
  }, 15_000);
});

// Issue #152 (UI-009): a read-only member sees the backups but no control that changes them.
describe('quem só pode ler (issue #152)', () => {
  it('vê os backups e o histórico, mas não oferece nenhum controlo de escrita', async () => {
    const name = 'home-erp-20261127T030000Z';
    mockApi({
      'GET /backup/status': { body: { config: { destinationId: 'default', schedule: { kind: 'off', hour: 3, minute: 0, weekday: 0 }, retention: { keepLast: 14 }, nextRun: null }, destinations: [{ id: 'default', ok: true }], running: null, maintenance: null, timezone: 'Europe/Lisbon', appVersion: '0.4.0' } },
      'GET /backup/backups': { body: [set(name, { lastVerify: { at: '2026-11-27T03:10:00Z', ok: true } })] },
      'GET /backup/jobs': { body: [] },
    });
    renderWithClient(
      <MemoryRouter>
        <BackupPage me={{ ...ME, readOnly: true }} />
      </MemoryRouter>,
      { ...ME, readOnly: true },
    );
    expect(await screen.findByText(name)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Fazer backup agora' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Verificar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ensaiar restauro' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Restaurar…' })).toBeNull();
  });
});
