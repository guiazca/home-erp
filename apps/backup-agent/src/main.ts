import { loadConfig } from './config';
import { JobManager } from './jobs';
import { makeRunner } from './runner';
import { makeSanitizer } from './sanitize';
import { createServer } from './server';
import { nextRun } from './schedule';
import { Store } from './state';

const cfg = loadConfig();
const sanitize = makeSanitizer([cfg.token, cfg.pg.password]);
const store = new Store(cfg.stateDir, {
  destinationId: cfg.destinations[0]!.id,
  schedule: { kind: 'off', hour: 3, minute: 0, weekday: 0 },
  retention: { keepLast: 14 },
  lastScheduledSlot: null,
});
const jobs = new JobManager(cfg, store, makeRunner(cfg.scriptsDir), sanitize);
jobs.recoverAfterRestart();

// Agendamento: vive neste processo, não depende de nenhum browser aberto.
// Uma execução perdida (serviço parado à hora marcada) corre uma vez ao arrancar.
setInterval(() => {
  const c = store.config;
  const slot = nextRun(c.schedule, c.lastScheduledSlot ? new Date(c.lastScheduledSlot) : new Date());
  if (!slot || slot.getTime() > Date.now()) return;
  store.setConfig({ ...c, lastScheduledSlot: slot.toISOString() });
  try {
    jobs.startBackup('schedule');
  } catch (e) {
    store.createJob({
      kind: 'backup',
      trigger: 'schedule',
      destinationId: c.destinationId,
      status: 'skipped',
      error: sanitize(e instanceof Error ? e.message : String(e)),
    });
  }
}, 30_000).unref();

const server = createServer(cfg, store, jobs);
server.listen(cfg.port, cfg.host, () => {
  console.warn(`[backup-agent] a escutar em ${cfg.host}:${cfg.port} (${cfg.destinations.length} destino(s) autorizado(s))`);
});
for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, () => server.close(() => process.exit(0)));
