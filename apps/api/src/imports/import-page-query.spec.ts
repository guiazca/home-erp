/** DE-12: the page query of the import history and of the lines of a batch. */
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ImportPageQuery } from './imports.controller';

const errorsOf = async (raw: Record<string, unknown>) => {
  const errors = await validate(plainToInstance(ImportPageQuery, raw));
  return errors.map((e) => e.property);
};

describe('the import page query (DE-12)', () => {
  it('accepts no parameters, a page size and a UUID cursor (query strings arrive as text)', async () => {
    expect(await errorsOf({})).toEqual([]);
    expect(await errorsOf({ limit: '50' })).toEqual([]);
    expect(await errorsOf({ limit: '200', cursor: '6f1c2c3e-2a4b-4c5d-8e9f-0a1b2c3d4e5f' })).toEqual([]);
  });

  it.each(['0', '201', 'many', '2.5'])('refuses a page size of %s', async (limit) => {
    expect(await errorsOf({ limit })).toEqual(['limit']);
  });

  it('refuses a cursor that is not an id', async () => {
    expect(await errorsOf({ cursor: 'not-an-id' })).toEqual(['cursor']);
  });
});
