/**
 * Avatar opcional do perfil. Guarda-se na própria linha do utilizador (é pequeno e
 * não entra na coleta de órfãos dos anexos). O tipo é o que o conteúdo prova, não o
 * que o cliente declara.
 */

/** Tamanho máximo de um avatar, em bytes. */
export const AVATAR_MAX_BYTES = 256 * 1024;

export const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type AvatarType = (typeof AVATAR_TYPES)[number];

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** O tipo de imagem pelas assinaturas do ficheiro, ou `null` se não é um tipo aceite. */
export function detectAvatarType(bytes: Buffer): AvatarType | null {
  if (bytes.length >= PNG_SIGNATURE.length && bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') {
    return 'image/webp';
  }
  return null;
}
