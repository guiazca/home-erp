import { useTranslation } from 'react-i18next';
import i18next from '../../i18n';
import { ApiError, type ProblemDetails } from '../../lib/api';
import { catalogText, translatedFieldMessages } from '../../lib/problem-text';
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
    const fields = Object.entries(translatedFieldMessages(problem))
      .filter(([field]) => !inlineFields.includes(field))
      .flatMap(([, messages]) => messages);
    const detail =
      catalogText(problem.messageCode, problem.messageParams) ??
      (problem.detail || problem.title || i18next.t('serverError', { ns: 'common', status: error.status }));
    return fields.length ? `${detail} ${fields.join(' · ')}` : detail;
  }
  return i18next.t('noConnection', { ns: 'common' });
}

/** Shown above cached data when its refresh failed: the data may be out of date (#135). */
export function StaleDataAlert() {
  const { t } = useTranslation('common');
  return <Alert tone="warning">{t('staleData')}</Alert>;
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
