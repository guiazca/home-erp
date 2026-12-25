// IMP-R14: what a confirmation request may contain, and how the batch closes. Synthetic data only.
import { describe, expect, it } from 'vitest';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { ConfirmImportDto } from './imports.controller';
import { MAX_STATEMENT_ROWS } from './import-reading';
import { assertDistinctRecords, closingUpdate } from './imports.service';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('ConfirmImportDto (IMP-R14)', () => {
  it('refuses more selections than a batch can hold', async () => {
    const selections = Array.from({ length: MAX_STATEMENT_ROWS + 1 }, (_, i) => ({ recordId: uuid(i + 1) }));
    const errors = await validate(plainToInstance(ConfirmImportDto, { selections }));
    expect(errors.length).toBeGreaterThan(0);
  });

  it('accepts a selection as large as a batch', async () => {
    const selections = Array.from({ length: MAX_STATEMENT_ROWS }, (_, i) => ({ recordId: uuid(i + 1) }));
    const errors = await validate(plainToInstance(ConfirmImportDto, { selections }));
    expect(errors).toEqual([]);
  });
});

describe('assertDistinctRecords (IMP-R14)', () => {
  it('refuses the same line selected twice, before anything is booked', () => {
    expect(() => assertDistinctRecords([{ recordId: uuid(1) }, { recordId: uuid(2) }, { recordId: uuid(1) }])).toThrow();
  });

  it('accepts distinct lines', () => {
    expect(() => assertDistinctRecords([{ recordId: uuid(1) }, { recordId: uuid(2) }])).not.toThrow();
  });
});

describe('closingUpdate (IMP-R14)', () => {
  it('records no status change when a line is still refused: the batch stays previewed', () => {
    expect(closingUpdate(2)).toEqual({ data: { status: 'PREVIEWED' }, changedFields: [] });
  });

  it('records the status change when the batch closes', () => {
    expect(closingUpdate(0)).toEqual({ data: { status: 'CONFIRMED', confirmedAt: expect.any(Date) }, changedFields: ['status'] });
  });
});
