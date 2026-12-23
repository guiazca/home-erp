import { describe, expect, it, vi } from 'vitest';
import { RecurringController } from './recurring.controller';
import type { RecurringService } from './recurring.service';

const HOUSEHOLD = '0190f3a4-0000-7000-8000-000000000001';
const RULE = '0190f3a4-0000-7000-8000-000000000002';
const CURSOR = '0190f3a4-0000-7000-8000-000000000003';
const AUTH = { userId: 'user-1', householdId: HOUSEHOLD, role: 'OWNER', sessionId: 'session-1', personId: null };

/** Controller with a fake service: covers reading the query parameters, without a database. */
function build() {
  const listDismissed = vi.fn().mockResolvedValue({ items: [], nextCursor: null });
  const controller = new RecurringController({ listDismissed } as unknown as RecurringService);
  return { controller, listDismissed };
}

describe('GET /finance/recurring/:id/dismissed-charges (parâmetros de query)', () => {
  it('um cursor mal formado devolve uma página vazia e não chega ao serviço', () => {
    const { controller, listDismissed } = build();

    expect(controller.listDismissed(HOUSEHOLD, AUTH, RULE, 'nao-e-uuid', '10')).toEqual({ items: [], nextCursor: null });
    expect(listDismissed).not.toHaveBeenCalled();
  });

  it('um cursor válido segue para o serviço', async () => {
    const { controller, listDismissed } = build();

    await controller.listDismissed(HOUSEHOLD, AUTH, RULE, CURSOR, '10');

    expect(listDismissed).toHaveBeenCalledWith(HOUSEHOLD, RULE, AUTH, { cursor: CURSOR, limit: 10 });
  });

  it('um limit inválido usa o padrão (sem 400)', async () => {
    const { controller, listDismissed } = build();

    for (const limit of ['abc', '0', '-3', '1.5', '']) {
      await controller.listDismissed(HOUSEHOLD, AUTH, RULE, undefined, limit);
    }

    for (const call of listDismissed.mock.calls) {
      expect(call[3]).toEqual({ cursor: undefined, limit: undefined });
    }
  });

  it('sem parâmetros, o serviço recebe apenas a regra', async () => {
    const { controller, listDismissed } = build();

    await controller.listDismissed(HOUSEHOLD, AUTH, RULE);

    expect(listDismissed).toHaveBeenCalledWith(HOUSEHOLD, RULE, AUTH, { cursor: undefined, limit: undefined });
  });
});
