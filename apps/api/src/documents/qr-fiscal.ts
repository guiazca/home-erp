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

export type QrParseResult =
  | { ok: true; value: QrFiscal; warnings: string[] }
  | { ok: false; errors: string[] };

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
  if (text.length === 0) return { ok: false, errors: ['QR vazio.'] };

  const fields: Record<string, string> = {};
  for (const part of text.split('*')) {
    const at = part.indexOf(':');
    if (at <= 0) {
      errors.push(`Campo mal formado: «${part.slice(0, 20)}».`);
      continue;
    }
    const code = part.slice(0, at);
    if (code in fields) {
      errors.push(`Campo ${code} repetido.`);
      continue;
    }
    fields[code] = part.slice(at + 1);
  }

  for (const code of MANDATORY) {
    if (!(code in fields) || fields[code] === '') errors.push(`Falta o campo ${code}.`);
  }

  const check = (code: string, valid: (v: string) => boolean, message: string) => {
    if (fields[code] !== undefined && fields[code] !== "" && !valid(fields[code])) errors.push(message);
  };
  check('A', (v) => /^\d{9}$/.test(v), 'NIF do emitente (A) tem de ter 9 dígitos.');
  check('B', (v) => /^\d{9}$/.test(v), 'NIF do adquirente (B) tem de ter 9 dígitos.');
  check('F', isRealDate, 'Data do documento (F) tem de ser AAAAMMDD válida.');
  check('N', (v) => MONEY.test(v), 'Total de impostos (N) tem de ter duas casas decimais.');
  check('O', (v) => MONEY.test(v), 'Total com impostos (O) tem de ter duas casas decimais.');
  check('Q', (v) => v.length === 4, 'Quatro caracteres do hash (Q) têm de ser 4.');
  check('R', (v) => /^\d{1,4}$/.test(v), 'Número do certificado (R) tem de ser numérico.');

  // Os campos I..K trazem as bases e os impostos por espaço fiscal; sem nenhum, não há decomposição.
  if (!Object.keys(fields).some((c) => /^[IJK]\d$/.test(c))) {
    warnings.push('Sem campos de IVA por taxa (I, J ou K): a base e o imposto não podem ser conferidos.');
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
      documentNumber: fields.G ?? '',
      atcud: fields.H!,
      totalTaxes: fields.N!,
      grossTotal: fields.O!,
      hashFour: fields.Q!,
      certificateNumber: fields.R!,
      fields,
    },
  };
}
