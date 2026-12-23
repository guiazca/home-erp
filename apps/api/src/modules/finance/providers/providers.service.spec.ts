import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ProvidersService } from './providers.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

/*
 * Updating a supplier records the names of the fields that really changed (invariant I6:
 * names, never values). The stand-in database honours the household filter and the
 * id / name lookups of the code.
 */

const H1 = 'h1';
const ID = 'prov-1';

const stored = {
  id: ID,
  householdId: H1,
  name: 'Operadora sintética',
  serviceType: 'Internet',
  country: 'PT',
  notes: null as string | null,
  isActive: true,
};

function build(opts: { row?: typeof stored | null; otherNames?: string[] } = {}) {
  const row = opts.row === undefined ? stored : opts.row;
  const tx = {
    $executeRaw: vi.fn(() => Promise.resolve(0)),
    provider: {
      findFirst: vi.fn((args: { where: { id?: string; householdId: string; name?: unknown } }) => {
        if (args.where.name !== undefined) {
          // The name check: any other supplier of the household already holding the name.
          return Promise.resolve(opts.otherNames?.length ? { id: 'other' } : null);
        }
        const found = row && row.id === args.where.id && row.householdId === args.where.householdId ? { ...row } : null;
        return Promise.resolve(found);
      }),
      update: vi.fn((_a: { where: { id: string }; data: Record<string, unknown> }) => Promise.resolve({})),
    },
    auditEvent: { create: vi.fn((_a: { data: Record<string, unknown> }) => Promise.resolve({})) },
  };
  const prisma = { $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx) };
  const service = new ProvidersService(prisma as unknown as PrismaService);
  const audit = () => tx.auditEvent.create.mock.calls[0]![0].data;
  return { service, tx, audit };
}

describe('ProvidersService.update: the audit records only the fields that changed', () => {
  it('a rename records the name alone', async () => {
    const { service, audit } = build();

    await service.update(H1, ID, { name: 'Operadora nova', serviceType: 'Internet', country: 'PT' });

    expect(audit()).toMatchObject({ action: 'provider.updated', entityId: ID, changedFields: ['name'] });
  });

  it('a save that sends the same values records no field at all', async () => {
    const { service, audit } = build();

    // Country arrives in lower case and notes with spaces: after normalising they are the stored values.
    await service.update(H1, ID, { name: 'Operadora sintética', serviceType: 'Internet', country: 'pt', notes: '   ' });

    expect(audit()).toMatchObject({ action: 'provider.updated', changedFields: [] });
  });

  it('a cleared optional field counts as a change, and so does a new one', async () => {
    const { service, audit } = build({ row: { ...stored, notes: 'antigo' } });

    await service.update(H1, ID, { serviceType: null, notes: 'novo' });

    expect(audit().changedFields).toEqual(['serviceType', 'notes']);
  });

  it('archiving records the archive action and the flag, reactivating the other action', async () => {
    const archive = build();
    await archive.service.update(H1, ID, { isActive: false });
    expect(archive.audit()).toMatchObject({ action: 'provider.archived', changedFields: ['isActive'] });

    const reactivate = build({ row: { ...stored, isActive: false } });
    await reactivate.service.update(H1, ID, { isActive: true });
    expect(reactivate.audit()).toMatchObject({ action: 'provider.reactivated', changedFields: ['isActive'] });
  });

  it('sending the flag with its current value is not an archive: no toggle action, nothing recorded', async () => {
    const { service, audit } = build();

    await service.update(H1, ID, { isActive: true });

    expect(audit()).toMatchObject({ action: 'provider.updated', changedFields: [] });
  });
});

describe('ProvidersService.update: scope and refusals', () => {
  it('answers not found for a supplier of another household, and writes nothing', async () => {
    const { service, tx } = build({ row: { ...stored, householdId: 'h2' } });

    await expect(service.update(H1, ID, { name: 'x' })).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.provider.update).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it('looks the supplier up within the household', async () => {
    const { service, tx } = build();

    await service.update(H1, ID, { isActive: false });

    expect(tx.provider.findFirst).toHaveBeenCalledWith({ where: { id: ID, householdId: H1 } });
  });

  it('refuses a name that another supplier of the household already holds, and writes nothing', async () => {
    const { service, tx } = build({ otherNames: ['Outra'] });

    await expect(service.update(H1, ID, { name: 'outra' })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.provider.update).not.toHaveBeenCalled();
  });

  it('refuses an empty name', async () => {
    const { service } = build();

    await expect(service.update(H1, ID, { name: '   ' })).rejects.toBeInstanceOf(BadRequestException);
  });
});
