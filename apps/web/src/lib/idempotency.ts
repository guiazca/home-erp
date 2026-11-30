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
  if (!error) return 'Erro desconhecido';

  const detail = error.detail?.toLowerCase() || '';
  const errorTitle = error.title?.toLowerCase() || '';

  // Specific error patterns
  if (error.status === 409) return 'Esta chave já foi usada com dados diferentes. Revise o formulário.';
  if (error.status === 408) return 'Tempo limite ultrapassado. Verifique a sua ligação e tente novamente.';
  if (error.status === 504) return 'Servidor indisponível. Tente novamente em alguns momentos.';
  if (error.status === 503) return 'Serviço em manutenção. Tente novamente em alguns momentos.';
  if (error.status === 502) return 'Ligação perdida. Tente novamente.';
  if (error.status === 500) return 'Erro no servidor. Tente novamente.';

  if (detail.includes('negativo')) return 'O valor não pode ser negativo.';
  if (detail.includes('categoria')) return 'A categoria escolhida não é válida para este tipo de movimento.';
  if (detail.includes('moeda')) return 'A moeda não corresponde à da conta.';
  if (detail.includes('fatura')) return 'Esta fatura tem uma situação que impede o pagamento.';

  // Default to detail or title
  if (error.detail) return error.detail;
  if (errorTitle) return errorTitle;

  return 'Erro ao guardar. Tente novamente.';
}
