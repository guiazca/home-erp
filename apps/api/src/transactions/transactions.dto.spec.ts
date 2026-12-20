import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { ListTransactionsQuery } from './transactions.controller';

/** The `kind` filter accepts only the movement kinds; anything else is a 400, never a query error. */
function kindErrors(kind: string) {
  const dto = Object.assign(new ListTransactionsQuery(), { kind });
  return validateSync(dto).map((e) => e.property);
}

describe('ListTransactionsQuery.kind', () => {
  it('accepts each movement kind', () => {
    for (const kind of ['EXPENSE', 'INCOME', 'TRANSFER', 'CARD_PAYMENT', 'BENEFIT_LOAD']) {
      expect(kindErrors(kind)).toEqual([]);
    }
  });

  it('rejects a kind outside the list', () => {
    expect(kindErrors('REFUND')).toEqual(['kind']);
    expect(kindErrors('expense')).toEqual(['kind']);
  });
});
