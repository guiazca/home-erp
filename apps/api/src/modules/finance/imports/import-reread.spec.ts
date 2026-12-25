import { describe, it, expect, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { rereadErrors, type PreviewPorts } from './import-preview';

// Synthetic OFX statement: invented payees, amounts and ids. Not a real bank export.
const OFX = [
  'OFXHEADER:100',
  'DATA:OFXSGML',
  'VERSION:102',
  'SECURITY:NONE',
  'ENCODING:USASCII',
  'CHARSET:1252',
  'COMPRESSION:NONE',
  'OLDFILEUID:NONE',
  'NEWFILEUID:NONE',
  '',
  '',
  '<OFX>',
  '<BANKMSGSRSV1><STMTTRNRS><STMTRS>',
  '<CURDEF>EUR',
  '<BANKACCTFROM><BANKID>000<ACCTID>FICT-0001<ACCTTYPE>CHECKING</BANKACCTFROM>',
  '<BANKTRANLIST>',
  '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261201<TRNAMT>-20.00<FITID>SYN-1<NAME>Padaria Sintetica</STMTTRN>',
  '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261202<TRNAMT>-5.50<FITID>SYN-2<NAME>Cafe Sintetico</STMTTRN>',
  '</BANKTRANLIST>',
  '</STMTRS></STMTTRNRS></BANKMSGSRSV1>',
  '</OFX>',
].join('\r\n');

/** Ports with one stored file whose bytes match the recorded hash, as the preview saw them. */
function portsWith(bytes: Buffer): PreviewPorts {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return {
    prisma: {
      fileObject: {
        findFirst: () => Promise.resolve({ storageKey: 'k', sha256, textEncoding: null }),
      },
    } as unknown as PreviewPorts['prisma'],
    storage: { get: () => Promise.resolve(bytes) } as unknown as PreviewPorts['storage'],
  };
}

const batch = {
  accountId: '00000000-0000-4000-8000-000000000001',
  fileId: '00000000-0000-4000-8000-000000000002',
  columnMapping: {
    date: 'Data',
    description: 'Descricao',
    amount: 'Valor',
    externalId: 'Id',
    delimiter: ';',
    dateFormat: 'iso',
    decimalSeparator: '.',
  },
};

describe('rereadErrors (IMP-R01)', () => {
  it('reports no errors for the valid lines of a stored OFX batch, not the OFX text read as CSV', async () => {
    const errors = await rereadErrors(portsWith(Buffer.from(OFX, 'utf8')), 'H', batch, 'EUR');

    expect(errors.size).toBe(2);
    for (const [, lineErrors] of errors) expect(lineErrors).toEqual([]);
  });
});

describe('rereadErrors: a stored original that cannot be trusted (IMP-R21)', () => {
  it('logs a warning, without the file content, when the stored bytes no longer match the recorded checksum', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      const ports = portsWith(Buffer.from(OFX, 'utf8'));
      ports.storage = {
        get: () => Promise.resolve(Buffer.from('bytes corrompidos, sem relação com o ficheiro')),
      } as unknown as PreviewPorts['storage'];

      const errors = await rereadErrors(ports, 'H', batch, 'EUR');

      expect(errors.size).toBe(0);
      expect(warn).toHaveBeenCalledTimes(1);
      const message = String(warn.mock.calls[0]?.[0]);
      expect(message).toContain(batch.fileId);
      expect(message).not.toContain('corrompidos');
    } finally {
      warn.mockRestore();
    }
  });

  it('logs a warning when the stored original cannot be read at all', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      const ports = portsWith(Buffer.from(OFX, 'utf8'));
      ports.storage = {
        get: () => Promise.reject(new Error('disco indisponível')),
      } as unknown as PreviewPorts['storage'];

      const errors = await rereadErrors(ports, 'H', batch, 'EUR');

      expect(errors.size).toBe(0);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });
});
