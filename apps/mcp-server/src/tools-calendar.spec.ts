import { describe, expect, it } from 'vitest';
import { ErpBadRequestError, type ErpClient } from './erp-client';
import { TOOLS } from './tools';

const calendar = TOOLS.find((t) => t.name === 'list_calendar')!;

function recordingErp(): { erp: ErpClient; calls: unknown[] } {
  const calls: unknown[] = [];
  const erp: ErpClient = {
    get: (...args) => {
      calls.push(args);
      return Promise.resolve({
        from: '2026-01-01',
        to: '2026-01-02',
        today: '2026-01-01',
        timezone: 'UTC',
        totalsByCurrency: {},
        events: [],
      });
    },
    post: () => Promise.resolve({}),
  };
  return { erp, calls };
}

describe('list_calendar: intervalo validado antes de chamar a API', () => {
  it('data inicial depois da final é recusada sem chamar a API', async () => {
    const { erp, calls } = recordingErp();
    await expect(calendar.run(erp, 'token', { from: '2026-02-01', to: '2026-01-01' })).rejects.toBeInstanceOf(ErpBadRequestError);
    expect(calls).toHaveLength(0);
  });

  it('366 dias inclusive passam; 367 são recusados sem chamar a API', async () => {
    const ok = recordingErp();
    await calendar.run(ok.erp, 'token', { from: '2026-01-01', to: '2027-01-01' });
    expect(ok.calls).toHaveLength(1);

    const tooLong = recordingErp();
    await expect(calendar.run(tooLong.erp, 'token', { from: '2026-01-01', to: '2027-01-02' })).rejects.toBeInstanceOf(ErpBadRequestError);
    expect(tooLong.calls).toHaveLength(0);
  });

  it('uma data que não existe (30 de fevereiro) é recusada', async () => {
    const { erp, calls } = recordingErp();
    await expect(calendar.run(erp, 'token', { from: '2026-02-30', to: '2026-03-01' })).rejects.toBeInstanceOf(ErpBadRequestError);
    expect(calls).toHaveLength(0);
  });
});
