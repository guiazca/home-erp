import i18next from '../i18n';

/**
 * The one idempotency key generator of the app: 128 random bits from the Web Crypto API, as 32 hex
 * characters (8-80 chars, letters and digits, accepted by the API). `getRandomValues` (unlike
 * `randomUUID`) also works over plain HTTP on the home network. Use it once per filled-in form, and
 * keep it across retries so a repeated request cannot record the movement twice.
 */
export function generateIdempotencyKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Portuguese translations for common API error messages.
 */
export function translateError(error: { status?: number; detail?: string; title?: string }): string {
  const t = (key: string) => i18next.t(`saveErrors.${key}`, { ns: 'labels' });
  if (!error) return t('unknown');

  const detail = error.detail?.toLowerCase() || '';

  // Specific error patterns
  if (error.status === 409) return t('keyReused');
  if (error.status === 408) return t('timeout');
  if (error.status === 504) return t('serverUnavailable');
  if (error.status === 503) return t('maintenance');
  if (error.status === 502) return t('connectionLost');
  if (error.status === 500) return t('serverError');

  if (detail.includes('negativo')) return t('negative');
  if (detail.includes('categoria')) return t('category');
  if (detail.includes('moeda')) return t('currency');
  if (detail.includes('fatura')) return t('invoice');

  // Default to detail or title
  if (error.detail) return error.detail;
  if (error.title) return error.title;

  return t('fallback');
}
