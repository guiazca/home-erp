import { describe, expect, it } from 'vitest';
import { parseQrFiscal } from './qr-fiscal';

// Exemplo ficticio, com os valores da especificação e NIF de exemplo.
const VALID =
  'A:123456789*B:999999990*C:PT*D:FT*E:N*F:20191231*G:FT AB2019/0035*H:CSDF7T5H-0035*' +
  'I1:PT*I7:80000.00*I8:18400.00*N:18400.00*O:98400.00*Q:kLp0*R:9999';

describe('leitor do QR fiscal português (#231)', () => {
  it('lê os campos de um QR válido', () => {
    const r = parseQrFiscal(VALID);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({
      issuerNif: '123456789',
      customerNif: '999999990',
      documentType: 'FT',
      documentStatus: 'N',
      documentDate: '20191231',
      documentNumber: 'FT AB2019/0035',
      atcud: 'CSDF7T5H-0035',
      totalTaxes: '18400.00',
      grossTotal: '98400.00',
      certificateNumber: '9999',
    });
    expect(r.warnings).toEqual([]);
  });

  it('avisa quando não há campos de IVA por taxa', () => {
    const r = parseQrFiscal(VALID.replace('*I1:PT*I7:80000.00*I8:18400.00', ''));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.warnings).toHaveLength(1);
  });

  it('recusa um QR sem um campo obrigatório', () => {
    const r = parseQrFiscal(VALID.replace('*H:CSDF7T5H-0035', ''));
    expect(r).toEqual({ ok: false, errors: [{ messageCode: 'DOCUMENT_QR_FIELD_MISSING', messageParams: { code: 'H' } }] });
  });

  it('recusa um NIF com número errado de dígitos', () => {
    const r = parseQrFiscal(VALID.replace('A:123456789', 'A:12345'));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toContainEqual({ messageCode: 'DOCUMENT_QR_ISSUER_NIF_INVALID' });
  });

  it('recusa uma data impossível', () => {
    const r = parseQrFiscal(VALID.replace('F:20191231', 'F:20191332'));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toContainEqual({ messageCode: 'DOCUMENT_QR_DATE_INVALID' });
  });

  it('recusa montantes sem duas casas decimais', () => {
    const r = parseQrFiscal(VALID.replace('O:98400.00', 'O:98400,00'));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toContainEqual({ messageCode: 'DOCUMENT_QR_GROSS_TOTAL_INVALID' });
  });

  it('recusa um campo repetido e um QR vazio', () => {
    expect(parseQrFiscal(`${VALID}*E:A`)).toMatchObject({ ok: false });
    expect(parseQrFiscal('   ')).toEqual({ ok: false, errors: [{ messageCode: 'DOCUMENT_QR_EMPTY' }] });
  });
});
