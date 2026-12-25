/**
 * Leitor do código QR das faturas portuguesas (#231).
 *
 * Lê a string do QR (campos `CODE:valor` separados por `*`) e valida o formato dos
 * campos obrigatórios. Não calcula impostos nem confirma o documento junto da AT:
 * só diz o que está no código e o que falta ou está mal formatado.
 *
 * Base: especificação técnica do código QR (Portaria n.º 195/2020, v1.0). Confirmar
 * que continua vigente antes de depender dela em produção.
 */

import { errorText } from '../../../shared/error-catalog';

/** Texto do catálogo (ADR-0036): o leitor devolve frases já traduzidas, como antes. */
const msg = (code: string, params?: Record<string, string | number>): string => errorText(code, params) ?? code;

export interface QrFiscal {
  issuerNif: string;
  customerNif: string;
  customerCountry: string;
  documentType: string;
  documentStatus: string;
  documentDate: string;
  documentNumber: string;
  atcud: string;
  totalTaxes: string;
  grossTotal: string;
  hashFour: string;
  certificateNumber: string;
  /** Campos presentes, tal como vieram, para quem precisar deles. */
  fields: Record<string, string>;
}

export type QrParseResult = { ok: true; value: QrFiscal; warnings: string[] } | { ok: false; errors: string[] };

const MANDATORY = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'N', 'O', 'Q', 'R'] as const;
const MONEY = /^-?\d+\.\d{2}$/;

function isRealDate(yyyymmdd: string): boolean {
  if (!/^\d{8}$/.test(yyyymmdd)) return false;
  const y = Number(yyyymmdd.slice(0, 4));
  const m = Number(yyyymmdd.slice(4, 6));
  const d = Number(yyyymmdd.slice(6, 8));
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Lê e valida a string de um QR fiscal português. */
export function parseQrFiscal(raw: string): QrParseResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const text = raw.trim();
  if (text.length === 0) return { ok: false, errors: [msg('QR_EMPTY')] };

  // No prototype: `code in fields` must not see constructor, toString… (senior review 01b FIN-51).
  const fields: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const part of text.split('*')) {
    const at = part.indexOf(':');
    if (at <= 0) {
      errors.push(msg('QR_FIELD_MALFORMED', { part: part.slice(0, 20) }));
      continue;
    }
    const code = part.slice(0, at);
    if (code in fields) {
      errors.push(msg('QR_FIELD_REPEATED', { code }));
      continue;
    }
    fields[code] = part.slice(at + 1);
  }

  for (const code of MANDATORY) {
    if (!(code in fields) || fields[code] === '') errors.push(msg('QR_FIELD_MISSING', { code }));
  }

  const check = (code: string, valid: (v: string) => boolean, message: string) => {
    if (fields[code] !== undefined && fields[code] !== '' && !valid(fields[code])) errors.push(message);
  };
  check('A', (v) => /^\d{9}$/.test(v), msg('QR_ISSUER_NIF'));
  check('B', (v) => /^\d{9}$/.test(v), msg('QR_CUSTOMER_NIF'));
  check('F', isRealDate, msg('QR_DOCUMENT_DATE'));
  check('N', (v) => MONEY.test(v), msg('QR_TAXES_TOTAL'));
  check('O', (v) => MONEY.test(v), msg('QR_GROSS_TOTAL'));
  check('Q', (v) => v.length === 4, msg('QR_HASH_LENGTH'));
  check('R', (v) => /^\d{1,4}$/.test(v), msg('QR_CERTIFICATE_NUMBER'));
  // The stored columns have fixed sizes (document_inbox_items): a longer value would fail on write and
  // answer 500 instead of 400 (senior review, 01b FIN-42).
  check('D', (v) => v.length <= 4, msg('QR_DOCUMENT_TYPE_LENGTH'));
  check('E', (v) => v.length === 1, msg('QR_DOCUMENT_STATUS_LENGTH'));
  check('G', (v) => v.length <= 60, msg('QR_DOCUMENT_NUMBER_LENGTH'));
  check('H', (v) => v.length <= 100, msg('QR_ATCUD_LENGTH'));

  // Os campos I..K trazem as bases e os impostos por espaço fiscal; sem nenhum, não há decomposição.
  if (!Object.keys(fields).some((c) => /^[IJK]\d$/.test(c))) {
    warnings.push(msg('QR_NO_TAX_FIELDS'));
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    warnings,
    value: {
      issuerNif: fields.A!,
      customerNif: fields.B!,
      customerCountry: fields.C!,
      documentType: fields.D!,
      documentStatus: fields.E!,
      documentDate: fields.F!,
      documentNumber: fields.G!,
      atcud: fields.H!,
      totalTaxes: fields.N!,
      grossTotal: fields.O!,
      hashFour: fields.Q!,
      certificateNumber: fields.R!,
      fields,
    },
  };
}
