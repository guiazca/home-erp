import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { ApiError, api } from '../../lib/api';
import { Button, ErrorAlert } from '../../ui';

interface ConsentRequest {
  clientName: string;
  scope: string;
  /** The household the access goes to, named by the server from the owner's session. */
  householdName: string;
}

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
    queryKey: ['oauth', 'authorization-request', query],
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

  return (
    <section aria-labelledby="oauth-consent-title" className="page oauth-consent">
      <h1 id="oauth-consent-title">{t('consent.title')}</h1>

      {request.isPending && <p role="status">{t('consent.loading')}</p>}
      {needsLogin && <p role="alert">{t('consent.needLogin')}</p>}
      {request.isError && !needsLogin && <p role="alert">{t('consent.invalidRequest')}</p>}

      {request.data && (
        <>
          <p>{t('consent.intro', { client: request.data.clientName })}</p>
          <p>{t('consent.household', { household: request.data.householdName })}</p>
          <p>
            <strong>{t('consent.scopeLabel')}:</strong> {t('consent.scopeRead')}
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
