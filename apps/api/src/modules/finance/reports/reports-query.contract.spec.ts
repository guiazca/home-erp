import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { BalancesQuery, ExportQuery } from './reports.controller';

// The global ValidationPipe runs with whitelist and forbidNonWhitelisted (main.ts).
const PIPE = { whitelist: true, forbidNonWhitelisted: true };
const UUID = '00000000-0000-4000-8000-00000000000a';

/** The report routes refuse the filters they do not apply, and export every kind it writes (FIN-60). */
describe('reports query contracts (FIN-60)', () => {
  it('balances takes the month and the holder, and refuses the view filters it would ignore', async () => {
    expect(await validate(plainToInstance(BalancesQuery, { month: '2026-12', holderPersonId: UUID }), PIPE)).toHaveLength(0);
    expect(await validate(plainToInstance(BalancesQuery, { accountId: UUID }), PIPE)).not.toHaveLength(0);
    expect(await validate(plainToInstance(BalancesQuery, { categoryId: UUID }), PIPE)).not.toHaveLength(0);
    expect(await validate(plainToInstance(BalancesQuery, { currency: 'EUR' }), PIPE)).not.toHaveLength(0);
  });

  it('the export filters by every kind it writes, and by no other', async () => {
    const kinds = ['EXPENSE', 'INCOME', 'TRANSFER', 'CARD_PAYMENT', 'ADJUSTMENT', 'OPENING_BALANCE', 'BENEFIT_LOAD'];
    for (const kind of kinds) {
      expect(await validate(plainToInstance(ExportQuery, { kind }), PIPE), kind).toHaveLength(0);
    }
    expect(await validate(plainToInstance(ExportQuery, { kind: 'NAO_EXISTE' }), PIPE)).not.toHaveLength(0);
  });
});
