import { describe, expect, it } from 'vitest';
import { parseQrFiscal } from './qr-fiscal';

// Synthetic QR, invented values.
const VALID =
  'A:123456789*B:999999990*C:PT*D:FT*E:N*F:20191231*G:FT AB2019/0035*H:CSDF7T5H-0035*' +
  'I1:PT*I7:80000.00*I8:18400.00*N:18400.00*O:98400.00*Q:kLp0*R:9999';

// Regression for senior review 01b FIN-51: a field whose code is a key of Object.prototype
// (constructor, toString) was reported as a repeated field, because `code in fields` sees inherited keys.
describe('leitor do QR: códigos que são chaves do protótipo (senior review 01b FIN-51)', () => {
  it('does not report a field called "constructor" as repeated', () => {
    const result = parseQrFiscal(`${VALID}*constructor:x`);

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.fields.constructor).toBe('x');
  });

  it('does not report a field called "toString" as repeated when the field is new', () => {
    const result = parseQrFiscal(`${VALID}*toString:y`);

    expect(result.ok).toBe(true);
  });
});
