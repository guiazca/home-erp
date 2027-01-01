import { vi } from 'vitest';
import { describe, expect, it } from 'vitest';
import { keepInvoiceFor, productsToRegister } from './DocumentInboxPage';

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

describe('keeping the invoice file with the products of its purchase', () => {
  it('uploads the file to the products of this expense only', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: { method?: string }) => {
        calls.push(`${init?.method ?? 'GET'} ${url}`);
        if (url.endsWith('/finance/warranties')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                today: '2027-01-01',
                products: [
                  { id: 'mine', expense: { id: 'tx-1' } },
                  { id: 'other', expense: { id: 'tx-2' } },
                  { id: 'no-expense', expense: null },
                ],
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(new Response(null, { status: 201 }));
      }),
    );
    const file = new File(['%PDF-1.4'], 'nota.pdf', { type: 'application/pdf' });
    await keepInvoiceFor('tx-1', file);
    expect(calls.filter((c) => c.startsWith('POST'))).toEqual(['POST /api/v1/finance/warranties/products/mine/invoice']);
    vi.unstubAllGlobals();
  });
});
