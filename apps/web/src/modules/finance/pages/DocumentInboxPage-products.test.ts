import { describe, expect, it } from 'vitest';
import { productsToRegister } from './DocumentInboxPage';

describe('products registered with an approved invoice', () => {
  it('drops the unnamed rows and dates the warranty from the document', () => {
    const result = productsToRegister(
      [
        { name: '  Máquina de lavar ', endDate: '2029-12-01' },
        { name: '   ', endDate: '' },
        { name: 'Torradeira', endDate: '' },
      ],
      '2026-12-01',
    );
    expect(result).toEqual([
      {
        name: 'Máquina de lavar',
        purchaseDate: '2026-12-01',
        warranties: [{ kind: 'LEGAL', startDate: '2026-12-01', endDate: '2029-12-01' }],
      },
      { name: 'Torradeira', purchaseDate: '2026-12-01', warranties: [] },
    ]);
  });

  it('sends no product when every row is empty', () => {
    expect(productsToRegister([{ name: '', endDate: '' }], '2026-12-01')).toEqual([]);
  });
});
