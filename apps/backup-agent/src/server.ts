import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { AgentConfig } from './config';
import { listBackups, planRetention, isBackupName } from './backups';
import { checkDestination } from './destinations';
import type { JobManager } from './jobs';
import { BusyError, InvalidRequestError } from './errors';
import { nextRun, validateSchedule } from './schedule';
import type { Store } from './state';

const MAX_BODY_BYTES = 4096;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => str(x)) : []);

function digest(v: string): Buffer {
  return createHash('sha256').update(v).digest();
}

export function tokenMatches(expected: string, header: string | undefined): boolean {
  const m = /^Bearer (.+)$/.exec(header ?? '');
  if (!m?.[1]) return false;
  return timingSafeEqual(digest(expected), digest(m[1]));
}

interface Reply {
  status: number;
  body: unknown;
}

export function createServer(cfg: AgentConfig, store: Store, jobs: JobManager): http.Server {
  const destStatus = () => cfg.destinations.map((d) => checkDestination(d, { requireMount: cfg.requireMount }));

  const status = (): unknown => {
    const c = store.config;
    return {
      config: {
        destinationId: c.destinationId,
        schedule: c.schedule,
        retention: c.retention,
        nextRun: nextRun(c.schedule, c.lastScheduledSlot ? new Date(c.lastScheduledSlot) : new Date())?.toISOString() ?? null,
      },
      destinations: destStatus(),
      running: jobs.running,
      maintenance: jobs.maintenance(),
      stateRecoveredFrom: store.recoveredFrom,
      timezone: process.env.TZ ?? 'UTC',
      appVersion: cfg.appVersion,
    };
  };

  const handle = (method: string, url: URL, body: Record<string, unknown>): Reply => {
    const p = url.pathname;
    const seg = p.split('/').filter(Boolean); // v1 ...
    if (seg[0] !== 'v1') return { status: 404, body: { error: 'not_found' } };

    if (method === 'GET' && p === '/v1/status') return { status: 200, body: status() };

    if (method === 'PUT' && p === '/v1/config') {
      const cur = store.config;
      const destId = body.destinationId === undefined ? cur.destinationId : str(body.destinationId);
      jobs.destination(destId);
      const schedule = body.schedule === undefined ? cur.schedule : validateSchedule(body.schedule);
      const keepLast = (body.retention as { keepLast?: unknown } | undefined)?.keepLast ?? cur.retention.keepLast;
      if (typeof keepLast !== 'number' || !Number.isInteger(keepLast) || keepLast < 1 || keepLast > 365) {
        throw new InvalidRequestError('A retenção tem de estar entre 1 e 365 backups.');
      }
      const changedSchedule = JSON.stringify(schedule) !== JSON.stringify(cur.schedule);
      store.setConfig({
        destinationId: destId,
        schedule,
        retention: { keepLast },
        lastScheduledSlot: changedSchedule ? new Date().toISOString() : cur.lastScheduledSlot,
      });
      return { status: 200, body: status() };
    }

    if (method === 'GET' && p === '/v1/backups') {
      const id = url.searchParams.get('destination') ?? store.config.destinationId;
      const dest = jobs.destination(id);
      const all = listBackups(dest);
      const wouldPrune = new Set(planRetention(all, store.config.retention.keepLast));
      return {
        status: 200,
        body: all.map((b) => {
          const last = store.jobs.find((j) => j.backupName === b.name && j.kind === 'verify' && j.status !== 'running');
          return {
            ...b,
            retentionCandidate: wouldPrune.has(b.name),
            lastVerify: last ? { at: last.finishedAt, ok: last.status === 'succeeded' } : null,
          };
        }),
      };
    }

    if (method === 'POST' && p === '/v1/backups') return { status: 202, body: jobs.startBackup('manual') };

    if (seg[1] === 'backups' && seg.length === 4 && method === 'POST') {
      const name = seg[2] ?? '';
      if (!isBackupName(name)) throw new InvalidRequestError('Nome de backup inválido.');
      const destId = typeof body.destinationId === 'string' ? body.destinationId : store.config.destinationId;
      if (seg[3] === 'verify') return { status: 202, body: jobs.startVerify(destId, name) };
      const acks = strList(body.acknowledge);
      if (seg[3] === 'rehearse') return { status: 202, body: jobs.startRehearse(destId, name, acks) };
      if (seg[3] === 'restore') return { status: 202, body: jobs.startRestore(destId, name, str(body.confirm), acks) };
    }

    if (method === 'GET' && p === '/v1/jobs') {
      // The limit is an integer from 1 to 200; anything else is refused, not clamped (L6-07).
      const raw = url.searchParams.get('limit');
      const limit = raw === null ? 50 : Number(raw);
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
        throw new InvalidRequestError('O limite tem de ser um inteiro entre 1 e 200.');
      }
      return { status: 200, body: store.jobs.slice(0, limit) };
    }
    if (method === 'GET' && seg[1] === 'jobs' && seg.length === 3) {
      const job = store.findJob(seg[2] ?? '');
      if (!job) return { status: 404, body: { error: 'not_found' } };
      return { status: 200, body: { ...job, log: store.readLog(job.id).slice(-64 * 1024) } };
    }

    if (method === 'POST' && p === '/v1/maintenance/clear') {
      if (body.confirm !== 'LIMPAR MANUTENCAO') throw new InvalidRequestError('Confirmação em falta ou incorreta.');
      jobs.clearMaintenance();
      return { status: 200, body: status() };
    }
    return { status: 404, body: { error: 'not_found' } };
  };

  return http.createServer((req, res) => {
    const send = (r: Reply): void => {
      const payload = JSON.stringify(r.body);
      res.writeHead(r.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(payload);
    };
    const url = new URL(req.url ?? '/', 'http://agent');
    if (req.method === 'GET' && url.pathname === '/healthz') {
      send({ status: 200, body: { status: 'ok' } });
      return;
    }
    if (!tokenMatches(cfg.token, req.headers.authorization)) {
      send({ status: 401, body: { error: 'unauthorized' } });
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    // Over the limit the body is still read to the end (so the answer can be sent on an open
    // connection), but nothing more is kept.
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size <= MAX_BODY_BYTES) chunks.push(c);
    });
    req.on('end', () => {
      if (size > MAX_BODY_BYTES) {
        send({ status: 413, body: { error: 'too_large', message: 'Pedido demasiado grande.' } });
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        const parsed: unknown = raw ? JSON.parse(raw) : {};
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new InvalidRequestError('Corpo inválido.');
        send(handle(req.method ?? 'GET', url, parsed as Record<string, unknown>));
      } catch (e) {
        // Only errors the service raised on purpose say something to the client; anything else is generic.
        if (e instanceof BusyError) send({ status: 409, body: { error: 'busy', message: e.message } });
        else if (e instanceof InvalidRequestError) send({ status: 400, body: { error: 'invalid', message: e.message } });
        else if (e instanceof SyntaxError) send({ status: 400, body: { error: 'invalid', message: 'JSON inválido.' } });
        else send({ status: 500, body: { error: 'internal' } });
      }
    });
  });
}
