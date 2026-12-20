import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BillsController } from './bills.controller';

const HOUSEHOLD = '0196f0a4-0000-7000-8000-000000000001';
const BILL_ID = '0196f0a4-0000-7000-8000-000000000002';

function setup(options: { contractId: string | null; auditFails?: boolean }) {
  const bill = { id: BILL_ID, contractId: options.contractId };
  const bills = { create: vi.fn().mockResolvedValue(bill) };
  const audit = {
    auditBill: vi.fn().mockImplementation(() =>
      options.auditFails ? Promise.reject(new Error('db down')) : Promise.resolve({}),
    ),
  };
  const adjustments = {};
  const controller = new BillsController(bills as never, audit as never, adjustments as never);
  return { controller, bills, audit };
}

const dto = {
  periodStart: '2026-01-01',
  periodEnd: '2026-01-31',
  issueDate: '2026-02-01',
  dueDate: '2026-02-15',
} as never;

describe('BillsController.create', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('compares a new bill with its contract right after saving it', async () => {
    const { controller, audit } = setup({ contractId: 'contract-1' });
    const result = await controller.create(HOUSEHOLD, { userId: 'u1' } as never, dto);
    expect(result).toEqual({ id: BILL_ID, contractId: 'contract-1' });
    expect(audit.auditBill).toHaveBeenCalledWith(HOUSEHOLD, BILL_ID, true);
  });

  it('does not compare a bill without a contract', async () => {
    const { controller, audit } = setup({ contractId: null });
    await controller.create(HOUSEHOLD, { userId: 'u1' } as never, dto);
    expect(audit.auditBill).not.toHaveBeenCalled();
  });

  it('still returns the saved bill when the comparison fails, and logs only the error name', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { controller } = setup({ contractId: 'contract-1', auditFails: true });
    const result = await controller.create(HOUSEHOLD, { userId: 'u1' } as never, dto);
    expect(result).toEqual({ id: BILL_ID, contractId: 'contract-1' });
    expect(logged).toHaveBeenCalledTimes(1);
    const [line] = logged.mock.calls[0] as [string];
    expect(JSON.parse(line)).toEqual({ msg: 'bill_audit_failed', billId: BILL_ID, error: 'Error' });
  });
});
