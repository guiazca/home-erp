/**
 * Warranties against a real PostgreSQL (schema finance): products, warranties, isolation
 * between households, and the calendar event of a warranty end. Synthetic data only.
 * Needs TEST_DATABASE_URL pointing at a disposable loopback database ending in "_it".
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from '../helpers';
import { WarrantiesService } from '../../../src/modules/finance/warranties/warranties.service';
import type { AttachmentsService } from '../../../src/platform/attachments/attachments.service';
import { CalendarService } from '../../../src/modules/finance/calendar/calendar.service';

const { prisma } = connect();
// These tests never store a file, so the attachments service is not called.
const warranties = new WarrantiesService(prisma, undefined as unknown as AttachmentsService);
const calendar = new CalendarService(prisma);
const OWNER = { role: 'OWNER', personId: null };
const NOW = new Date('2027-01-01T10:00:00.000Z');

let HOUSE_A: string;
let HOUSE_B: string;

describe('warranties (PostgreSQL)', () => {
  beforeAll(async () => {
    HOUSE_A = (await makeHousehold(prisma, 'WAR-A')).householdId;
    HOUSE_B = (await makeHousehold(prisma, 'WAR-B')).householdId;
  });

  beforeEach(async () => {
    await prisma.warranty.deleteMany({ where: { householdId: { in: [HOUSE_A, HOUSE_B] } } });
    await prisma.transaction.deleteMany({ where: { householdId: { in: [HOUSE_A, HOUSE_B] } } });
    await prisma.warrantyProduct.deleteMany({ where: { householdId: { in: [HOUSE_A, HOUSE_B] } } });
  });

  afterAll(async () => {
    await prisma.household.deleteMany({ where: { id: { in: [HOUSE_A, HOUSE_B] } } });
  });

  it('stores a product with its warranties and returns them with their status', async () => {
    const created = await warranties.createProduct(
      HOUSE_A,
      {
        name: 'Máquina de lavar',
        storeName: 'Loja B',
        purchaseDate: '2026-06-01',
        warranties: [
          { kind: 'LEGAL', startDate: '2026-06-01', endDate: '2028-06-01' },
          { kind: 'EXTENDED', startDate: '2026-06-01', endDate: '2027-01-20' },
        ],
      },
      NOW,
    );

    expect(created.warranties.map((w) => [w.kind, w.status])).toEqual([
      ['EXTENDED', 'ENDING'],
      ['LEGAL', 'ACTIVE'],
    ]);
    const list = await warranties.list(HOUSE_A, NOW);
    expect(list.products.map((p) => p.name)).toEqual(['Máquina de lavar']);
  });

  it('keeps every household apart: reads, edits, deletes and new warranties', async () => {
    const product = await warranties.createProduct(
      HOUSE_A,
      { name: 'Aspirador', warranties: [{ kind: 'LEGAL', startDate: '2026-01-01', endDate: '2028-01-01' }] },
      NOW,
    );
    const warrantyId = product.warranties[0]!.id;

    expect((await warranties.list(HOUSE_B, NOW)).products).toEqual([]);
    await expect(warranties.get(HOUSE_B, product.id, NOW)).rejects.toBeInstanceOf(NotFoundException);
    await expect(warranties.updateProduct(HOUSE_B, product.id, { name: 'Roubado' }, NOW)).rejects.toBeInstanceOf(NotFoundException);
    await expect(warranties.deleteProduct(HOUSE_B, product.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      warranties.addWarranty(HOUSE_B, product.id, { kind: 'EXTENDED', startDate: '2026-01-01', endDate: '2029-01-01' }, NOW),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(warranties.deleteWarranty(HOUSE_B, warrantyId)).rejects.toBeInstanceOf(NotFoundException);

    const still = await warranties.get(HOUSE_A, product.id, NOW);
    expect(still.name).toBe('Aspirador');
    expect(still.warranties).toHaveLength(1);
  });

  it('shows the warranty end in the calendar as information only, never in the total to pay', async () => {
    await warranties.createProduct(
      HOUSE_A,
      { name: 'Frigorífico', warranties: [{ kind: 'LEGAL', startDate: '2024-01-15', endDate: '2027-01-15' }] },
      NOW,
    );

    const { events, totalsByCurrency } = await calendar.events(
      HOUSE_A,
      { from: new Date('2027-01-01'), to: new Date('2027-01-31') },
      NOW,
      OWNER,
    );
    const end = events.find((e) => e.source === 'WARRANTY');

    expect(end).toMatchObject({ date: '2027-01-15', status: 'INFO', countsInTotal: false, direction: 'NONE' });
    // Only the name: the web adds the words, in the person's language.
    expect(end?.title).toBe('Frigorífico');
    expect(totalsByCurrency).toEqual([]);
  });

  it('links a product to an expense of its own household only', async () => {
    const mine = await prisma.transaction.create({
      data: {
        id: '00000000-0000-4000-8000-0000000000a1',
        householdId: HOUSE_A,
        kind: 'EXPENSE',
        description: 'Loja fictícia',
        date: new Date('2026-06-01T00:00:00.000Z'),
        provenance: 'MANUAL',
      },
    });
    const theirs = await prisma.transaction.create({
      data: {
        id: '00000000-0000-4000-8000-0000000000b1',
        householdId: HOUSE_B,
        kind: 'EXPENSE',
        description: 'Despesa de outra casa',
        date: new Date('2026-06-01T00:00:00.000Z'),
        provenance: 'MANUAL',
      },
    });
    const product = await warranties.createProduct(HOUSE_A, { name: 'Micro-ondas', warranties: [] }, NOW);

    const linked = await warranties.updateProduct(HOUSE_A, product.id, { transactionId: mine.id }, NOW);
    expect(linked.expense).toEqual({ id: mine.id, date: '2026-06-01', description: 'Loja fictícia' });

    await expect(warranties.updateProduct(HOUSE_A, product.id, { transactionId: theirs.id }, NOW)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect((await warranties.get(HOUSE_A, product.id, NOW)).expense?.id).toBe(mine.id);

    const unlinked = await warranties.updateProduct(HOUSE_A, product.id, { transactionId: null }, NOW);
    expect(unlinked.expense).toBeNull();
    // The expense itself is never changed by the link.
    expect(await prisma.transaction.findUniqueOrThrow({ where: { id: mine.id } })).toMatchObject({ description: 'Loja fictícia' });
  });

  it('edits a product, adds and removes a warranty, and records each change with its author', async () => {
    const actorId = '00000000-0000-4000-8000-0000000000c1';
    const product = await warranties.createProduct(HOUSE_A, { name: 'Torradeira', brand: 'Marca A' }, NOW, actorId);
    await warranties.updateProduct(HOUSE_A, product.id, { name: 'Torradeira', brand: null, purchaseDate: '2026-06-01' }, NOW, actorId);
    const withWarranty = await warranties.addWarranty(
      HOUSE_A,
      product.id,
      { kind: 'EXTENDED', startDate: '2026-06-01', endDate: '2029-06-01' },
      NOW,
      actorId,
    );
    expect(withWarranty).toMatchObject({ brand: null, purchaseDate: '2026-06-01', warranties: [{ kind: 'EXTENDED', status: 'ACTIVE' }] });
    await warranties.deleteWarranty(HOUSE_A, withWarranty.warranties[0]!.id, actorId);
    expect((await warranties.get(HOUSE_A, product.id, NOW)).warranties).toEqual([]);
    await warranties.deleteProduct(HOUSE_A, product.id, actorId);
    expect(await prisma.warrantyProduct.count({ where: { id: product.id } })).toBe(0);

    const events = await prisma.auditEvent.findMany({ where: { householdId: HOUSE_A, entityId: product.id } });
    expect(events.map((e) => e.action).sort()).toEqual([
      'warranty.added',
      'warranty.removed',
      'warranty_product.created',
      'warranty_product.removed',
      'warranty_product.updated',
    ]);
    expect(events.every((e) => e.actorId === actorId)).toBe(true);
    // The name was sent unchanged, so it is not a change.
    expect(events.find((e) => e.action === 'warranty_product.updated')?.changedFields.sort()).toEqual(['brand', 'purchaseDate']);
  });

  it('does not show another household warranty in the calendar', async () => {
    await warranties.createProduct(
      HOUSE_B,
      { name: 'Outra casa', warranties: [{ kind: 'LEGAL', startDate: '2026-01-01', endDate: '2027-01-15' }] },
      NOW,
    );
    const { events } = await calendar.events(HOUSE_A, { from: new Date('2027-01-01'), to: new Date('2027-01-31') }, NOW, OWNER);
    expect(events.filter((e) => e.source === 'WARRANTY')).toEqual([]);
  });
});
