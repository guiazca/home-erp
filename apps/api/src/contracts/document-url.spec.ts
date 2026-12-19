import { describe, expect, it } from 'vitest';
import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreateContractDto, UpdateContractDto } from './contracts.controller';

const base = { providerId: '00000000-0000-4000-8000-000000000001', name: 'Internet', currency: 'EUR', startDate: '2026-01-01' };
const check = (documentUrl: unknown, dto: ClassConstructor<object> = CreateContractDto) =>
  validateSync(plainToInstance(dto, { ...base, documentUrl })).length === 0;

describe('contract document link (issue #276)', () => {
  it('accepts http and https links, including local network hosts', () => {
    expect(check('https://paperless.example.test/documents/42')).toBe(true);
    expect(check('http://192.168.1.20:8000/contrato.pdf')).toBe(true);
    expect(check('http://nas/contratos/internet.pdf')).toBe(true);
  });

  it('refuses executable schemes, local paths, credentials and blank values', () => {
    expect(check('javascript:alert(1)')).toBe(false);
    expect(check('data:text/html,<p>x</p>')).toBe(false);
    expect(check('file:///Users/x/contrato.pdf')).toBe(false);
    expect(check('/Volumes/NAS/contrato.pdf')).toBe(false);
    expect(check('https://user:secret@example.test/doc')).toBe(false);
    expect(check('')).toBe(false);
    expect(check('x'.repeat(2049))).toBe(false);
  });

  it('allows clearing the link on update and leaves it out when not sent', () => {
    expect(check(null, UpdateContractDto)).toBe(true);
    expect(validateSync(plainToInstance(UpdateContractDto, {})).length).toBe(0);
  });
});
