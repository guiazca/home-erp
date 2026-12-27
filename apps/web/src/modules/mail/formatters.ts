/** Bytes as megabytes for display only. Sizes are not money, so a float is acceptable here. */
export function formatMegabytes(bytes: number, locale = 'pt-PT'): string {
  return (bytes / 1_048_576).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}
