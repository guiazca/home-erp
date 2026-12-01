import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { CorrelationMiddleware } from './correlation.middleware';

function run(events: string[]) {
  const res = Object.assign(new EventEmitter(), { statusCode: 200, writableFinished: events.includes('finish'), setHeader: vi.fn() });
  const req = { method: 'GET', path: '/api/v1/slow', header: () => undefined };
  new CorrelationMiddleware().use(req as unknown as Request, res as unknown as Response, vi.fn());
  for (const e of events) res.emit(e);
}

describe('request completion log (QA-001 PRF-006)', () => {
  const spy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  afterEach(() => spy.mockClear());

  it('logs a request that finishes once', () => {
    run(['finish', 'close']);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(spy.mock.calls[0]?.[0])).aborted).toBeUndefined();
  });

  it('logs a request the client abandoned before the response finished', () => {
    run(['close']);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(spy.mock.calls[0]?.[0])).aborted).toBe(true);
  });
});
