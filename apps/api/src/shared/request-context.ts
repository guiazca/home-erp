import { AsyncLocalStorage } from 'node:async_hooks';

const storage = new AsyncLocalStorage<string>();

/** Runs a request with its correlation id available to everything it calls. */
export function runWithRequestId<T>(requestId: string, work: () => T): T {
  return storage.run(requestId, work);
}

/** Undefined outside an HTTP request (server commands, background jobs). */
export function currentRequestId(): string | undefined {
  return storage.getStore();
}
