import { ApiError, type ProblemDetails } from '../../lib/api';
import { Alert } from '../primitives/Alert';

/**
 * The message to show for a failed request; null when there is no error.
 * Messages of the fields in `inlineFields` are left out: their field shows them (#153).
 */
export function problemMessage(error: unknown, { inlineFields = [] }: { inlineFields?: string[] } = {}): string | null {
  if (!error) return null;
  if (error instanceof ApiError) {
    // A body without JSON (or without title or detail) must still say that the request failed.
    const problem: Partial<ProblemDetails> = error.problem ?? {};
    const fields = Object.entries(problem.errors ?? {})
      .filter(([field]) => !inlineFields.includes(field))
      .flatMap(([, messages]) => messages);
    const detail = problem.detail || problem.title || `Erro do servidor (HTTP ${error.status}).`;
    return fields.length ? `${detail} ${fields.join(' · ')}` : detail;
  }
  return 'Não foi possível contactar o servidor.';
}

/** Shown above cached data when its refresh failed: the data may be out of date (#135). */
export function StaleDataAlert() {
  return <Alert tone="warning">Estes dados podem estar desatualizados: não foi possível atualizá-los.</Alert>;
}

/** Renders nothing when there is no error; `null` means "no error", not "unknown failure". */
export function ErrorAlert({
  error,
  inlineFields,
  'data-testid': testId,
}: {
  error: unknown;
  inlineFields?: string[];
  'data-testid'?: string;
}) {
  const message = problemMessage(error, { inlineFields });
  return message ? <Alert data-testid={testId}>{message}</Alert> : null;
}
