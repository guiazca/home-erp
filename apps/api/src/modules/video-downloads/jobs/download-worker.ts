/** A queued job, identified without its content. The executor reads the rest, filtered by household. */
export interface QueuedRef {
  householdId: string;
  jobId: string;
}

export interface DownloadWorkerDeps {
  /** Oldest queued jobs across households, at most `limit`. Only identifiers leave the query. */
  nextQueued: (limit: number) => Promise<QueuedRef[]>;
  execute: (householdId: string, jobId: string) => Promise<unknown>;
  concurrency: number;
  /** Receives a fixed code, never the raw error message, which may contain a URL. */
  onError: (reason: 'execute-failed') => void;
}

const key = (ref: QueuedRef): string => `${ref.householdId}:${ref.jobId}`;

/**
 * Starts queued jobs in this process, never more than `concurrency` at once and never
 * the same job twice. Each job runs through the executor, which owns every state change.
 */
export class DownloadWorker {
  private readonly running = new Map<string, Promise<void>>();

  constructor(private readonly deps: DownloadWorkerDeps) {}

  get active(): number {
    return this.running.size;
  }

  /** Starts up to the free slots. Returns how many jobs were started by this call. */
  async tick(): Promise<number> {
    const free = this.deps.concurrency - this.running.size;
    if (free <= 0) return 0;
    const candidates = await this.deps.nextQueued(free + this.running.size);
    const fresh = candidates.filter((ref) => !this.running.has(key(ref))).slice(0, free);
    for (const ref of fresh) {
      const k = key(ref);
      const attempt = this.deps
        .execute(ref.householdId, ref.jobId)
        .then(
          () => undefined,
          () => this.deps.onError('execute-failed'),
        )
        .finally(() => this.running.delete(k));
      this.running.set(k, attempt);
    }
    return fresh.length;
  }

  /** Resolves when every job started so far has finished. */
  async idle(): Promise<void> {
    await Promise.all([...this.running.values()]);
  }
}

export interface DownloadWorkerLoopDeps {
  worker: DownloadWorker;
  /** Removes old temporary files. Runs once per process, before the first tick, when no job is running. */
  sweep: () => Promise<unknown>;
  /** True while the application is in maintenance: no work starts. */
  paused: () => boolean;
  /** Asks the running downloads to stop, so that maintenance does not wait for them. */
  interrupt: () => void;
  /** Counts the pass as work so maintenance waits for it. Returns the function that ends it. */
  beginWork: () => () => void;
  intervalMs: number;
  onError: (reason: 'pass-failed') => void;
}

/** Periodic driver of the worker. One pass at a time; a slow pass is not overlapped by the next timer tick. */
export class DownloadWorkerLoop {
  private timer?: NodeJS.Timeout;
  private pass: Promise<void> | null = null;
  private swept = false;

  constructor(private readonly deps: DownloadWorkerLoopDeps) {}

  start(): void {
    void this.run();
    this.timer = setInterval(() => void this.run(), this.deps.intervalMs);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  run(): Promise<void> {
    if (this.pass) return this.pass;
    // Checks and counts the work with no await in between, so maintenance cannot slip in.
    if (this.deps.paused()) {
      this.deps.interrupt();
      return Promise.resolve();
    }
    const done = this.deps.beginWork();
    this.pass = (async () => {
      try {
        if (!this.swept) {
          await this.deps.sweep();
          this.swept = true;
        }
        await this.deps.worker.tick();
      } catch {
        this.deps.onError('pass-failed');
      } finally {
        done();
        this.pass = null;
      }
    })();
    return this.pass;
  }
}
