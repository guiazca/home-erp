import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * main.ts é o ponto de entrada: liga configuração, estado, operações, agendamento
 * e HTTP. Testa-se a ligação entre as peças (com as peças substituídas) e o
 * encerramento. Não se arranca nenhum processo nem se abre a porta real.
 */
const h = vi.hoisted(() => ({
  cfg: {
    host: '127.0.0.1',
    port: 4444,
    token: 't'.repeat(40),
    destinations: [
      { id: 'default', path: '/destinos/default' },
      { id: 'usb', path: '/destinos/usb' },
    ],
    stateDir: '/estado',
    scriptsDir: '/scripts',
    pg: { password: 'pw' },
  },
  server: { listen: vi.fn(), close: vi.fn() },
  jobs: { recoverAfterRestart: vi.fn() },
  storeObj: { marker: 'store' },
}));

vi.mock('./config', () => ({ loadConfig: vi.fn(() => h.cfg) }));
vi.mock('./jobs', () => ({
  JobManager: vi.fn(function () {
    return h.jobs;
  }),
}));
vi.mock('./runner', () => ({ makeRunner: vi.fn(() => 'RUNNER'), stopRunningScripts: vi.fn(() => Promise.resolve()) }));
vi.mock('./sanitize', () => ({ makeSanitizer: vi.fn(() => 'SANITIZE') }));
vi.mock('./server', () => ({ createServer: vi.fn(() => h.server) }));
vi.mock('./scheduler', () => ({ schedulerTick: vi.fn() }));
vi.mock('./state', () => ({
  Store: vi.fn(function () {
    return h.storeObj;
  }),
}));

async function loadMain() {
  vi.resetModules();
  return import('./main');
}

beforeEach(() => {
  vi.clearAllMocks();
  h.server.listen.mockImplementation((_port: number, _host: string, cb?: () => void) => cb?.());
  h.server.close.mockImplementation((cb?: () => void) => cb?.());
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('arranque do serviço (main.ts)', () => {
  it('cria o estado com o primeiro destino autorizado e o agendamento desligado', async () => {
    await loadMain();
    const { Store } = await import('./state');
    expect(Store).toHaveBeenCalledWith('/estado', {
      destinationId: 'default',
      schedule: { kind: 'off', hour: 3, minute: 0, weekday: 0 },
      retention: { keepLast: 14 },
      lastScheduledSlot: null,
    });
  });

  it('recupera operações interrompidas ANTES de começar a escutar', async () => {
    await loadMain();
    const { createServer } = await import('./server');
    expect(h.jobs.recoverAfterRestart).toHaveBeenCalledTimes(1);
    const recoverOrder = h.jobs.recoverAfterRestart.mock.invocationCallOrder[0] ?? Infinity;
    const listenOrder = h.server.listen.mock.invocationCallOrder[0] ?? -1;
    expect(recoverOrder).toBeLessThan(listenOrder);
    expect(createServer).toHaveBeenCalledWith(h.cfg, h.storeObj, h.jobs);
  });

  it('escuta no endereço e porta configurados e avisa quantos destinos estão autorizados', async () => {
    await loadMain();
    expect(h.server.listen).toHaveBeenCalledWith(4444, '127.0.0.1', expect.any(Function));
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('2 destino(s)'));
  });
});

describe('agendamento', () => {
  it('verifica o agendamento a cada 30 s, com o relógio atual', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-13T10:00:00Z') });
    await loadMain();
    const { schedulerTick } = await import('./scheduler');
    expect(schedulerTick).not.toHaveBeenCalled();
    vi.advanceTimersByTime(30_000);
    expect(schedulerTick).toHaveBeenCalledTimes(1);
    const [store, jobs, sanitize, now] = vi.mocked(schedulerTick).mock.calls[0] ?? [];
    expect(store).toBe(h.storeObj);
    expect(jobs).toBe(h.jobs);
    expect(sanitize).toBe('SANITIZE');
    expect((now as Date).toISOString()).toBe('2026-12-13T10:00:30.000Z');
  });
});

describe('encerramento', () => {
  it('SIGTERM e SIGINT fecham o servidor e terminam com código 0', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    const on = vi.spyOn(process, 'on').mockImplementation((() => process) as never);
    await loadMain();
    const handlers = new Map(on.mock.calls.map(([sig, fn]) => [sig, fn]));
    expect([...handlers.keys()].sort()).toEqual(['SIGINT', 'SIGTERM']);

    for (const sig of ['SIGTERM', 'SIGINT'] as const) {
      exit.mockClear();
      handlers.get(sig)?.();
      // The running scripts are stopped first; the server closes after that (senior review, 02 L6-06).
      await new Promise((r) => setImmediate(r));
      expect(h.server.close).toHaveBeenLastCalledWith(expect.any(Function));
      expect(exit).toHaveBeenLastCalledWith(0);
    }
  });
});
