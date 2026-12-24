import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { errorText } from '../../src/shared/error-catalog';
import { validateAssetFields } from '../../src/modules/finance/investments/asset-rules';
import { assertValid, expenseProblem } from '../../src/modules/finance/refunds/refund-amounts';
import { parseQrFiscal } from '../../src/modules/finance/documents/qr-fiscal';

/**
 * ADR-0036: refusals that reach the person carry a catalog code (or a catalog text
 * built from one), never a sentence written in the code.
 */
describe('refusal texts are catalog codes', () => {
  it('asset rules report codes, and every code has a catalog text', () => {
    const issues = validateAssetFields({ assetClass: 'ACAO', code: 'PETR 4' });
    expect(issues).toEqual([{ code: 'INVESTMENT_CODE_FORMAT' }]);
    expect(errorText('INVESTMENT_CODE_FORMAT')).toBe('O código só admite letras e números (até 12 caracteres), sem espaços.');
  });

  it('a refund refusal is a code, and assertValid throws it as messageCode', () => {
    const problem = expenseProblem({ kind: 'INCOME' } as never);
    expect(problem).toEqual({ code: 'REFUND_EXPENSE_NOT_EXPENSE' });
    let thrown: unknown;
    try {
      assertValid(problem);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(BadRequestException);
    expect((thrown as BadRequestException).getResponse()).toEqual({ messageCode: 'REFUND_EXPENSE_NOT_EXPENSE', messageParams: undefined });
  });

  it('QR refusals keep their text, now read from the catalog', () => {
    expect(parseQrFiscal('   ')).toEqual({ ok: false, errors: ['QR vazio.'] });
  });
});
