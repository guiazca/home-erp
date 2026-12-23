import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import fs from 'node:fs';
import { textOrCode } from '../../shared/error-catalog';

export interface MaintenanceState {
  since: string;
  phase: string;
  /** Which operation holds the block: the backup service waits for its own. */
  blockId?: string;
}

/**
 * Lê a bandeira de manutenção escrita pelo serviço de backup durante um
 * restauro. Vive num volume partilhado (só leitura aqui) e não na base de
 * dados, porque a base é substituída durante o restauro. Sem a variável
 * MAINTENANCE_FILE (desenvolvimento) o mecanismo está desligado.
 *
 * `start()` observa a bandeira de 500 em 500 ms, mesmo sem pedidos: quando ela
 * desaparece, chama `onCleared` (a API expulsa do pool as ligações que o
 * restauro terminou à força).
 */
@Injectable()
export class MaintenanceService implements OnModuleDestroy {
  private readonly logger = new Logger(MaintenanceService.name);
  private cache: { at: number; value: MaintenanceState | null } = { at: 0, value: null };
  private timer?: NodeJS.Timeout;
  private wasActive = false;
  private reconnecting: MaintenanceState | null = null;
  private inFlight = 0;

  constructor(
    private readonly file: string | undefined = process.env.MAINTENANCE_FILE,
    private readonly onCleared?: () => Promise<unknown>,
  ) {}

  current(now = Date.now()): MaintenanceState | null {
    if (!this.file) return null;
    if (now - this.cache.at < 400) return this.cache.value;
    let value: MaintenanceState | null = null;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<MaintenanceState>;
      const blockId = (raw as { jobId?: unknown }).jobId;
      value = {
        since: String(raw.since ?? ''),
        phase: String(raw.phase ?? textOrCode('MAINTENANCE_PHASE_DEFAULT')),
        ...(typeof blockId === 'string' ? { blockId } : {}),
      };
    } catch {
      value = null;
    }
    if (value) this.wasActive = true;
    else if (this.wasActive && !this.reconnecting) {
      this.wasActive = false;
      if (this.onCleared) {
        // Continua em manutenção até as ligações estarem refeitas: nenhum pedido apanha o pool a meio.
        this.reconnecting = { since: new Date(now).toISOString(), phase: textOrCode('MAINTENANCE_PHASE_RECONNECTING') };
        void this.onCleared()
          // Maintenance lifts anyway, so that the service is not stuck; the failure must be seen.
          .catch((error: unknown) =>
            this.logger.error(JSON.stringify({ msg: 'maintenance_renewal_failed', error: (error as Error).message })),
          )
          .finally(() => {
            this.reconnecting = null;
            this.cache = { at: 0, value: null };
          });
      }
    }
    value = value ?? this.reconnecting;
    this.cache = { at: now, value };
    return value;
  }

  /** Reads the flag now. Everything admitted after this call sees what it saw. */
  fresh(): MaintenanceState | null {
    this.cache = { at: 0, value: null };
    return this.current();
  }

  /**
   * Counts one unit of work that may write (a request being handled, a rule
   * being topped up). The returned function ends it, once. A restore waits until
   * none is left (QA-001 BKP-008). The caller checks `current()` and calls this
   * without awaiting in between.
   */
  beginWork(): () => void {
    this.inFlight += 1;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      this.inFlight -= 1;
    };
  }

  get workInFlight(): number {
    return this.inFlight;
  }

  start(intervalMs = 500): void {
    if (!this.file || this.timer) return;
    this.timer = setInterval(() => this.current(), intervalMs);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
