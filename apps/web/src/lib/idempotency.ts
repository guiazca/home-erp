import i18next from '../i18n';

/**
 * Generate unique idempotency key for transaction creation.
 * Format: 8-80 chars, alphanumeric + hyphen + underscore
 * Persists across retries to prevent duplicate transactions on network failures.
 */
export function generateIdempotencyKey(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 15);
  const random2 = Math.random().toString(36).substring(2, 15);
  return `key-${timestamp}-${random}${random2}`.substring(0, 80);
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
