import { ApiError } from './api';

/**
 * Messages of a validation problem, keyed by the field they belong to (#153).
 * A failure that names no field, or is not an API answer, gives an empty map,
 * so the screen keeps its general message for it.
 */
export function fieldErrorsOf(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError)) return {};
  const errors = error.problem.errors ?? {};
  return Object.fromEntries(
    Object.entries(errors)
      .map(([field, messages]) => [field, messages.join(' ')] as const)
      .filter(([, message]) => message.length > 0),
  );
}
