import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { ApiError, api } from '../../lib/api';
import { Button, ErrorAlert } from '../../ui';
import { queryKeys } from '../../lib/query-keys';

interface ConsentRequest {
  clientName: string;
  scope: string;
  /** The household the access goes to, named by the server from the owner's session. */
  householdName: string;
}

/**
 * The scopes this screen knows how to describe, with the catalog key of each text. A scope not in this
 * list is refused: the screen never describes a permission it does not understand (WEB-13-04, ADR-0051).
 */
const SCOPE_TEXT_KEYS: Record<string, string> = {
  'home-erp:read': 'consent.scopeRead',
};

/**
 * Consent for a remote AI client (ADR-0051). The server checks every parameter; this
 * screen only shows them and sends the owner's decision back.
 */
export function OAuthConsentPage() {
  const { t } = useTranslation('oauth');
  const [searchParams] = useSearchParams();
  const query = searchParams.toString();
  const params = Object.fromEntries(searchParams.entries());

  const request = useQuery({
    queryKey: queryKeys.oauth.authorizationRequest(query),
    queryFn: () => api.get<ConsentRequest>(`/oauth/authorization-request?${query}`),
    retry: false,
  });

  const decide = useMutation({
    mutationFn: (decision: 'approve' | 'deny') =>
      api.post<{ redirectTo: string }>('/oauth/authorization-request/decision', { ...params, decision }),
    onSuccess: (result) => {
      window.location.assign(result.redirectTo);
    },
  });

  const needsLogin = request.error instanceof ApiError && request.error.status === 401;
  const scopeKey = request.data ? SCOPE_TEXT_KEYS[request.data.scope] : undefined;

  return (
    <section aria-labelledby="oauth-consent-title" className="page oauth-consent">
      <h1 id="oauth-consent-title">{t('consent.title')}</h1>

      {request.isPending && <p role="status">{t('consent.loading')}</p>}
      {needsLogin && <p role="alert">{t('consent.needLogin')}</p>}
      {request.isError && !needsLogin && <p role="alert">{t('consent.invalidRequest')}</p>}
      {request.data && !scopeKey && <p role="alert">{t('consent.invalidRequest')}</p>}

      {request.data && scopeKey && (
        <>
          <p>{t('consent.intro', { client: request.data.clientName })}</p>
          <p>{t('consent.household', { household: request.data.householdName })}</p>
          <p>
            <strong>{t('consent.scopeLabel')}:</strong> <code>{request.data.scope}</code> — {t(scopeKey)}
          </p>
          <div className="actions">
            <Button onClick={() => decide.mutate('approve')} disabled={decide.isPending}>
              {t('consent.approve')}
            </Button>
            <Button variant="secondary" onClick={() => decide.mutate('deny')} disabled={decide.isPending}>
              {t('consent.deny')}
            </Button>
          </div>
          {decide.isSuccess && <p role="status">{t('consent.done')}</p>}
          {decide.isError && <ErrorAlert error={decide.error} />}
        </>
      )}
    </section>
  );
}
