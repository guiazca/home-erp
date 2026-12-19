import { ApiError, type ProblemDetails } from '../../lib/api';
import { Alert } from '../primitives/Alert';

/** The message to show for a failed request; null when there is no error. */
export function problemMessage(error: unknown): string | null {
  if (!error) return null;
  if (error instanceof ApiError) {
    // A body without JSON (or without title or detail) must still say that the request failed.
    const problem: Partial<ProblemDetails> = error.problem ?? {};
    const fields = Object.values(problem.errors ?? {}).flat();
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
export function ErrorAlert({ error }: { error: unknown }) {
  const message = problemMessage(error);
  return message ? <Alert>{message}</Alert> : null;
}
