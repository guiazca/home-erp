import { BadRequestException, HttpException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { readStoredReason, reason, reasonOfRefusal, storeReason } from './reason';

describe('reason', () => {
  it('carries only the code when there are no params', () => {
    expect(reason('IMPORT_X')).toEqual({ code: 'IMPORT_X' });
  });

  it('carries the params when given', () => {
    expect(reason('IMPORT_X', { line: 3 })).toEqual({ code: 'IMPORT_X', params: { line: 3 } });
  });
});

describe('storeReason and readStoredReason', () => {
  it('round-trips a reason with its params', () => {
    const value = reason('IMPORT_DUPLICATE', { date: '2026-01-02', amount: '10.00' });
    expect(readStoredReason(storeReason(value))).toEqual(value);
  });

  it('returns null for a line without a stored reason', () => {
    expect(readStoredReason(null)).toBeNull();
  });

  it('keeps a legacy Portuguese text under a legacy code, so nothing is lost', () => {
    expect(readStoredReason('Linha duplicada')).toEqual({
      code: 'IMPORT_LEGACY_REASON',
      params: { text: 'Linha duplicada' },
    });
  });

  it('treats JSON without a string code as legacy text', () => {
    expect(readStoredReason('{"code":42}')).toEqual({
      code: 'IMPORT_LEGACY_REASON',
      params: { text: '{"code":42}' },
    });
    expect(readStoredReason('null')).toEqual({ code: 'IMPORT_LEGACY_REASON', params: { text: 'null' } });
  });
});

describe('reasonOfRefusal', () => {
  it('uses the messageCode and params the refusal was thrown with', () => {
    const error = new BadRequestException({ messageCode: 'IMPORT_BAD_DATE', messageParams: { row: 7 } });
    expect(reasonOfRefusal(error)).toEqual({ code: 'IMPORT_BAD_DATE', params: { row: 7 } });
  });

  it('keeps a generic reason for a refusal without a code', () => {
    expect(reasonOfRefusal(new HttpException('plain', 400))).toEqual({ code: 'IMPORT_REFUSAL_UNKNOWN' });
  });
});
