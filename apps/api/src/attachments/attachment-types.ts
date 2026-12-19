/**
 * Anexos de contratos e faturas (issue #284).
 *
 * O tipo que se guarda é o que o conteúdo prova, não o que o cliente declara: um
 * ficheiro que se diz PDF e não começa por `%PDF-` é recusado.
 */

/** Tamanho máximo de um anexo, em bytes. Um PDF de fatura cabe com folga. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export const ALLOWED_ATTACHMENT_TYPES = ['application/pdf', 'image/png', 'image/jpeg'] as const;
export type AttachmentType = (typeof ALLOWED_ATTACHMENT_TYPES)[number];

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** O tipo real do conteúdo pelas assinaturas dos ficheiros, ou `null` se não é um tipo aceite. */
export function detectAttachmentType(bytes: Buffer): AttachmentType | null {
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (bytes.length >= PNG_SIGNATURE.length && bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  return null;
}
