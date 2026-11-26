import { describe, expect, it } from 'vitest';
import { headerColumns } from './BenefitImport';

describe('headerColumns', () => {
  it('detects the delimiter and strips quotes and the byte order mark', () => {
    expect(headerColumns('\uFEFFData;Descrição;Montante\r\n1;2;3')).toEqual(['Data', 'Descrição', 'Montante']);
    expect(headerColumns('"date","description","amount"\n')).toEqual(['date', 'description', 'amount']);
  });
});
