import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { Button, ErrorAlert, QueryState } from '../../ui';
import { queryKeys } from '../../lib/query-keys';

/** One device in the list (D-10). The server decides which sessions are the person's. */
interface SessionItem {
  id: string;
  device: { browser: string; os: string };
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

const QUERY_KEY = queryKeys.auth.sessions();

/** Browsers the server can name; anything else is "other". Names of products stay as they are. */
const BROWSER_NAMES: Record<string, string> = {
  chrome: 'Chrome',
  firefox: 'Firefox',
  edge: 'Edge',
  safari: 'Safari',
};

export function SessionsSection({ root = '/' }: { root?: string }) {
  const { t } = useTranslation('profile');
  const queryClient = useQueryClient();
  const query = useQuery<SessionItem[]>({ queryKey: QUERY_KEY, queryFn: () => api.get<SessionItem[]>('/auth/sessions') });
  const [pendingCurrent, setPendingCurrent] = useState<string | null>(null);

  const deviceLabel = (device: SessionItem['device']): string =>
    t('sessions.device', {
      browser: BROWSER_NAMES[device.browser] ?? t(`sessions.browser.${device.browser}`),
      os: t(`sessions.os.${device.os}`),
    });

  const revoke = useMutation({
    mutationFn: (vars: { id: string; current: boolean }) => api.post(`/auth/sessions/${vars.id}/revoke`, { confirmCurrent: vars.current }),
    onSuccess: (_result, vars) => {
      // Ending the current session logs this browser out: send it back to the sign-in.
      if (vars.current) {
        window.location.assign(root);
        return;
      }
      setPendingCurrent(null);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });

  return (
    <section className="section-gap" aria-labelledby="sessions-title">
      <h2 id="sessions-title">{t('sessions.title')}</h2>
      <p className="small muted">{t('sessions.hint')}</p>
      <QueryState query={query}>
        {(sessions) => (
          <>
            {sessions.length === 0 && <p className="muted">{t('sessions.empty')}</p>}
            <ul className="session-list">
              {sessions.map((session) => (
                <li key={session.id} className="session-row">
                  <div>
                    <strong>{deviceLabel(session.device)}</strong>
                    {session.current && <span className="badge"> {t('sessions.current')}</span>}
                    <div className="small muted">{t('sessions.createdAt', { date: formatDateTime(session.createdAt) })}</div>
                    <div className="small muted">{t('sessions.lastSeen', { date: formatDateTime(session.lastSeenAt) })}</div>
                  </div>
                  {session.current ? (
                    pendingCurrent === session.id ? (
                      <div className="actions">
                        <p role="alert">{t('sessions.confirmCurrent')}</p>
                        <Button onClick={() => revoke.mutate({ id: session.id, current: true })} disabled={revoke.isPending}>
                          {t('sessions.confirm')}
                        </Button>
                        <Button variant="secondary" onClick={() => setPendingCurrent(null)} disabled={revoke.isPending}>
                          {t('sessions.cancel')}
                        </Button>
                      </div>
                    ) : (
                      <Button variant="secondary" onClick={() => setPendingCurrent(session.id)} disabled={revoke.isPending}>
                        {t('sessions.revokeCurrent')}
                      </Button>
                    )
                  ) : (
                    <Button
                      variant="secondary"
                      onClick={() => revoke.mutate({ id: session.id, current: false })}
                      disabled={revoke.isPending}
                    >
                      {t('sessions.revoke')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {revoke.isSuccess && <p role="status">{t('sessions.done')}</p>}
            {revoke.isError && <ErrorAlert error={revoke.error} />}
          </>
        )}
      </QueryState>
    </section>
  );
}
