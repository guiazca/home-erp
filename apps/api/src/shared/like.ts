/**
 * Prisma's case-insensitive `equals` runs as ILIKE without escaping, so "_" and
 * "%" in a name act as wildcards. Escape them to compare the text literally.
 */
export const likeLiteral = (value: string): string => value.replace(/[\\%_]/g, '\\$&');
