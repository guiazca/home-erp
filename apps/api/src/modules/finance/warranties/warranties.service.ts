import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { formatIso, parseIso } from '../../../shared/dates';
import { todayIn } from '../../../shared/today';
import { newId } from '../../../shared/id';
import { warrantyStatus, type WarrantyStatus } from './warranty-status';
import { AttachmentsService, type AttachmentUpload } from '../../../platform/attachments/attachments.service';

export const WARRANTY_KINDS = ['LEGAL', 'MANUFACTURER', 'EXTENDED'] as const;
export type WarrantyKindValue = (typeof WARRANTY_KINDS)[number];

export const MAX_PRODUCT_NAME_LENGTH = 200;

export interface WarrantyInput {
  kind: WarrantyKindValue;
  startDate: string;
  endDate: string;
  notes?: string | null;
}

export interface ProductInput {
  name: string;
  brand?: string | null;
  model?: string | null;
  storeName?: string | null;
  purchaseDate?: string | null;
  deliveryDate?: string | null;
  notes?: string | null;
  warranties?: WarrantyInput[];
  /** The expense this product came from; null unlinks it. */
  transactionId?: string | null;
}

export interface WarrantyView {
  id: string;
  kind: WarrantyKindValue;
  startDate: string;
  endDate: string;
  notes: string | null;
  status: WarrantyStatus;
}

export interface ProductView {
  id: string;
  name: string;
  brand: string | null;
  model: string | null;
  storeName: string | null;
  purchaseDate: string | null;
  deliveryDate: string | null;
  notes: string | null;
  /** True when an invoice or receipt is stored for this product. */
  hasInvoice: boolean;
  /** The expense this product came from, when one was linked: only its id, date and description. */
  expense: { id: string; date: string; description: string } | null;
  /** Nearest end first, so the product that needs attention comes first. */
  warranties: WarrantyView[];
}

const trimmed = (value: string | null | undefined): string | null => {
  const text = value?.trim();
  return text ? text : null;
};

/** A civil date from the person's input. A malformed one is a 400, never a 500. */
function dateOf(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException({ messageCode: 'DATE_INVALID' });
  const date = parseIso(value);
  if (Number.isNaN(date.getTime()) || formatIso(date) !== value) throw new BadRequestException({ messageCode: 'DATE_INVALID' });
  return date;
}

const optionalDate = (value: string | null | undefined): Date | null => (value ? dateOf(value) : null);

/** Checks everything a warranty needs before anything is written. Throws the error code the person sees. */
function checkWarranty(input: WarrantyInput): { kind: WarrantyKindValue; startDate: Date; endDate: Date; notes: string | null } {
  if (!WARRANTY_KINDS.includes(input.kind)) throw new BadRequestException({ messageCode: 'WARRANTY_KIND_INVALID' });
  const startDate = dateOf(input.startDate);
  const endDate = dateOf(input.endDate);
  if (endDate.getTime() <= startDate.getTime()) {
    throw new BadRequestException({ messageCode: 'WARRANTY_END_BEFORE_START' });
  }
  return { kind: input.kind, startDate, endDate, notes: trimmed(input.notes) };
}

function checkName(name: string | undefined): string {
  const value = name?.trim() ?? '';
  if (!value) throw new BadRequestException({ messageCode: 'WARRANTY_NAME_REQUIRED' });
  if (value.length > MAX_PRODUCT_NAME_LENGTH) throw new BadRequestException({ messageCode: 'WARRANTY_NAME_TOO_LONG' });
  return value;
}

/**
 * The rows that register one product and its warranties. Shared by the warranty module and the
 * approval of an expense, so both apply the same checks before anything is written.
 */
export function productCreateData(
  householdId: string,
  input: ProductInput,
  now: Date,
): Prisma.WarrantyProductUncheckedCreateInput & { id: string } {
  const name = checkName(input.name);
  const warranties = (input.warranties ?? []).map(checkWarranty);
  const id = newId();
  return {
    id,
    householdId,
    name,
    brand: trimmed(input.brand),
    model: trimmed(input.model),
    storeName: trimmed(input.storeName),
    purchaseDate: optionalDate(input.purchaseDate),
    deliveryDate: optionalDate(input.deliveryDate),
    notes: trimmed(input.notes),
    transactionId: input.transactionId ?? null,
    createdAt: now,
    warranties: {
      create: warranties.map((w) => ({ id: newId(), householdId, ...w })),
    },
  };
}

type ProductRow = {
  id: string;
  name: string;
  brand: string | null;
  model: string | null;
  storeName: string | null;
  purchaseDate: Date | null;
  deliveryDate: Date | null;
  notes: string | null;
  invoiceFileId: string | null;
  transactionId: string | null;
  transaction: { id: string; date: Date; description: string } | null;
  warranties: { id: string; kind: WarrantyKindValue; startDate: Date; endDate: Date; notes: string | null }[];
};

/**
 * Products the household owns and their warranties. Every query filters by householdId:
 * another household's product is "not found", never read or changed. The status of each
 * warranty is computed on read from today's date in the household's time zone.
 */
@Injectable()
export class WarrantiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attachments: AttachmentsService,
  ) {}

  async list(householdId: string, now: Date = new Date()): Promise<{ today: string; products: ProductView[] }> {
    const today = await this.today(householdId, now);
    const rows = await this.prisma.warrantyProduct.findMany({
      where: { householdId },
      include: {
        warranties: { orderBy: [{ endDate: 'asc' }, { id: 'asc' }] },
        transaction: { select: { id: true, date: true, description: true } },
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    const products = rows.map((row) => this.view(row, today));
    products.sort((a, b) => nearestEnd(a) - nearestEnd(b));
    return { today: formatIso(today), products };
  }

  async createProduct(householdId: string, input: ProductInput, now: Date = new Date()): Promise<ProductView> {
    const data = productCreateData(householdId, input, now);
    await this.prisma.$transaction(async (tx) => {
      await tx.warrantyProduct.create({ data });
    });
    return this.get(householdId, data.id, now);
  }

  async get(householdId: string, id: string, now: Date = new Date()): Promise<ProductView> {
    const row = await this.prisma.warrantyProduct.findFirst({
      where: { id, householdId },
      include: {
        warranties: { orderBy: [{ endDate: 'asc' }, { id: 'asc' }] },
        transaction: { select: { id: true, date: true, description: true } },
      },
    });
    if (!row) throw new NotFoundException({ messageCode: 'WARRANTY_PRODUCT_NOT_FOUND' });
    return this.view(row, await this.today(householdId, now));
  }

  async updateProduct(householdId: string, id: string, input: Partial<ProductInput>, now: Date = new Date()): Promise<ProductView> {
    const current = await this.prisma.warrantyProduct.findFirst({ where: { id, householdId }, select: { id: true } });
    if (!current) throw new NotFoundException({ messageCode: 'WARRANTY_PRODUCT_NOT_FOUND' });
    const data: Record<string, unknown> = {};
    if (input.name !== undefined) data.name = checkName(input.name);
    if (input.brand !== undefined) data.brand = trimmed(input.brand);
    if (input.model !== undefined) data.model = trimmed(input.model);
    if (input.storeName !== undefined) data.storeName = trimmed(input.storeName);
    if (input.notes !== undefined) data.notes = trimmed(input.notes);
    if (input.purchaseDate !== undefined) data.purchaseDate = optionalDate(input.purchaseDate);
    if (input.deliveryDate !== undefined) data.deliveryDate = optionalDate(input.deliveryDate);
    if (input.transactionId !== undefined) data.transactionId = await this.expenseId(householdId, input.transactionId);
    await this.prisma.warrantyProduct.updateMany({ where: { id, householdId }, data });
    return this.get(householdId, id, now);
  }

  async deleteProduct(householdId: string, id: string): Promise<void> {
    const { count } = await this.prisma.warrantyProduct.deleteMany({ where: { id, householdId } });
    if (count === 0) throw new NotFoundException({ messageCode: 'WARRANTY_PRODUCT_NOT_FOUND' });
  }

  async addWarranty(householdId: string, productId: string, input: WarrantyInput, now: Date = new Date()): Promise<ProductView> {
    const product = await this.prisma.warrantyProduct.findFirst({ where: { id: productId, householdId }, select: { id: true } });
    if (!product) throw new NotFoundException({ messageCode: 'WARRANTY_PRODUCT_NOT_FOUND' });
    const data = checkWarranty(input);
    await this.prisma.warranty.create({ data: { id: newId(), householdId, productId, createdAt: now, ...data } });
    return this.get(householdId, productId, now);
  }

  /** Stores the invoice or receipt of a product as proof of purchase. Replaces nothing: the previous file stays. */
  async setInvoice(
    householdId: string,
    productId: string,
    upload: AttachmentUpload,
    actorId?: string,
    now: Date = new Date(),
  ): Promise<ProductView> {
    const product = await this.prisma.warrantyProduct.findFirst({ where: { id: productId, householdId }, select: { id: true } });
    if (!product) throw new NotFoundException({ messageCode: 'WARRANTY_PRODUCT_NOT_FOUND' });
    const { fileId } = await this.attachments.storeFile(
      householdId,
      upload,
      { entityType: 'WarrantyProduct', entityId: productId },
      actorId,
    );
    await this.prisma.warrantyProduct.updateMany({ where: { id: productId, householdId }, data: { invoiceFileId: fileId } });
    return this.get(householdId, productId, now);
  }

  /** The stored invoice of a product, read back and verified. */
  async invoice(householdId: string, productId: string) {
    const product = await this.prisma.warrantyProduct.findFirst({
      where: { id: productId, householdId },
      select: { invoiceFileId: true },
    });
    if (!product) throw new NotFoundException({ messageCode: 'WARRANTY_PRODUCT_NOT_FOUND' });
    if (!product.invoiceFileId) throw new NotFoundException({ messageCode: 'WARRANTY_INVOICE_NOT_FOUND' });
    return this.attachments.downloadFile(householdId, product.invoiceFileId);
  }

  async deleteWarranty(householdId: string, id: string): Promise<void> {
    const { count } = await this.prisma.warranty.deleteMany({ where: { id, householdId } });
    if (count === 0) throw new NotFoundException({ messageCode: 'WARRANTY_NOT_FOUND' });
  }

  /** An expense of this household, or null to unlink. Another household's expense is "not found". */
  private async expenseId(householdId: string, transactionId: string | null): Promise<string | null> {
    if (transactionId === null) return null;
    const expense = await this.prisma.transaction.findFirst({ where: { id: transactionId, householdId }, select: { id: true } });
    if (!expense) throw new NotFoundException({ messageCode: 'WARRANTY_EXPENSE_NOT_FOUND' });
    return expense.id;
  }

  private async today(householdId: string, now: Date): Promise<Date> {
    const household = await this.prisma.household.findUniqueOrThrow({ where: { id: householdId }, select: { timezone: true } });
    return todayIn(household.timezone, now);
  }

  private view(row: ProductRow, today: Date): ProductView {
    return {
      id: row.id,
      name: row.name,
      brand: row.brand,
      model: row.model,
      storeName: row.storeName,
      purchaseDate: row.purchaseDate ? formatIso(row.purchaseDate) : null,
      deliveryDate: row.deliveryDate ? formatIso(row.deliveryDate) : null,
      notes: row.notes,
      hasInvoice: row.invoiceFileId !== null,
      expense: row.transaction
        ? { id: row.transaction.id, date: formatIso(row.transaction.date), description: row.transaction.description }
        : null,
      warranties: [...row.warranties]
        .sort((a, b) => a.endDate.getTime() - b.endDate.getTime() || a.id.localeCompare(b.id))
        .map((w) => ({
          id: w.id,
          kind: w.kind,
          startDate: formatIso(w.startDate),
          endDate: formatIso(w.endDate),
          notes: w.notes,
          status: warrantyStatus(w.endDate, today),
        })),
    };
  }
}

function nearestEnd(product: ProductView): number {
  const ends = product.warranties.map((w) => parseIso(w.endDate).getTime());
  return ends.length ? Math.min(...ends) : Number.POSITIVE_INFINITY;
}
