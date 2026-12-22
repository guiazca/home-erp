/**
 * Real type of an uploaded statement, read from its bytes (issue #282).
 *
 * The extension is only checked against the content: a file that claims one format
 * and contains another is refused, and nothing is parsed on the strength of its name.
 */

export type DetectedFormat = 'pdf' | 'ofx' | 'text' | 'binary';

/** Bytes inspected to decide whether a file is text. */
const TEXT_PROBE_BYTES = 8192;

/** Extensions the importer knows, and the content each one must have. */
const EXPECTED_BY_EXTENSION: Record<string, Exclude<DetectedFormat, 'binary'>> = {
  pdf: 'pdf',
  ofx: 'ofx',
  qfx: 'ofx',
  csv: 'text',
  txt: 'text',
};

export type FormatRefusal = {
  ok: false;
  code:
    | 'IMPORT_FORMAT_UNRECOGNISED'
    | 'IMPORT_FORMAT_MISMATCH'
    | 'IMPORT_PDF_NOT_SUPPORTED';
  params?: Record<string, string>;
};

export type FormatCheck = { ok: true; format: Exclude<DetectedFormat, 'binary'> } | FormatRefusal;

/** The type the bytes prove. Only signatures and the absence of NUL bytes are used. */
export function detectStatementFormat(bytes: Buffer): DetectedFormat {
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';

  const head = bytes.subarray(0, TEXT_PROBE_BYTES);
  if (head.includes(0x00)) return 'binary';

  // OFX 1.x (SGML) starts with an OFXHEADER line; OFX 2.x (XML) carries an <OFX> root.
  const headText = head.toString('latin1');
  if (headText.startsWith('OFXHEADER:') || headText.includes('<OFX>')) return 'ofx';

  return 'text';
}

/** Extension of a filename, lowercased, or `null` when there is none. */
function extensionOf(filename: string): string | null {
  const dot = filename.lastIndexOf('.');
  if (dot < 0 || dot === filename.length - 1) return null;
  return filename.slice(dot + 1).toLowerCase();
}

/**
 * Decides whether an upload may enter the importer, from its content first.
 * PDF is recognised but refused until a text extractor is approved (issue #282).
 */
export function checkStatementFile(filename: string, bytes: Buffer): FormatCheck {
  const detected = detectStatementFormat(bytes);
  if (detected === 'binary') {
    return { ok: false, code: 'IMPORT_FORMAT_UNRECOGNISED' };
  }

  const extension = extensionOf(filename);
  const expected = extension === null ? undefined : EXPECTED_BY_EXTENSION[extension];
  if (expected !== undefined && expected !== detected) {
    return {
      ok: false,
      code: 'IMPORT_FORMAT_MISMATCH',
      params: { declared: extension!, detected },
    };
  }

  if (detected === 'pdf') return { ok: false, code: 'IMPORT_PDF_NOT_SUPPORTED' };
  return { ok: true, format: detected };
}
