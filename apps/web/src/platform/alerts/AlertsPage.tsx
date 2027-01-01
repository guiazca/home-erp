import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { formatDateTime } from '../../lib/format';
import { queryKeys } from '../../lib/query-keys';
import { Alert, Button, Loading } from '../../ui';
import { ALERTS_POLL_MS } from './AlertBell';
import { listAlerts, markAlertsRead, type AlertList, type AlertView } from './api';
import { alertText } from './alert-text';
import { alertsInScope } from './scope';

/** Every open alert, unread first. Marking as read never changes the alert itself. */
export function AlertsPage({ inScope }: { inScope: ((link: string) => boolean) | null }) {
  const { t } = useTranslation('alerts');
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.alerts.list,
    queryFn: listAlerts,
    refetchInterval: ALERTS_POLL_MS,
    refetchOnWindowFocus: true,
  });
  const mark = useMutation({
    mutationFn: (ids: string[]) => markAlertsRead(ids),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.alerts.all }),
  });

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>
      <p className="muted small flush">{t('intro')}</p>
      {query.data === undefined && query.isError && <Alert>{t('list.error')}</Alert>}
      {query.data === undefined && !query.isError && <Loading label={t('list.loading')} />}
      {query.data && <AlertsBody data={query.data} inScope={inScope} markError={mark.isError} onMark={(ids) => mark.mutate(ids)} />}
    </>
  );
}

function AlertsBody({
  data,
  inScope,
  markError,
  onMark,
}: {
  data: AlertList;
  inScope: ((link: string) => boolean) | null;
  markError: boolean;
  onMark: (ids: string[]) => void;
}) {
  const { t } = useTranslation('alerts');
  const shown = alertsInScope(data.alerts, inScope);
  const unread = shown.filter((a) => a.readAt === null);
  const text = (a: AlertView) => alertText((key, options) => t(key, options), a);

  if (shown.length === 0) return <p className="muted">{t('list.empty')}</p>;

  return (
    <>
      {markError && <Alert>{t('list.markError')}</Alert>}
      <div className="alert-toolbar">
        <Button variant="secondary" disabled={unread.length === 0} onClick={() => onMark(unread.map((a) => a.id))}>
          {t('list.markAllRead')}
        </Button>
      </div>
      <ul className="alert-list">
        {shown.map((a) => (
          <AlertRow key={a.id} alert={a} text={text(a)} onMark={onMark} />
        ))}
      </ul>
      {data.more && <p className="muted small">{t('list.more')}</p>}
    </>
  );
}

function AlertRow({ alert, text, onMark }: { alert: AlertView; text: string; onMark: (ids: string[]) => void }) {
  const { t } = useTranslation('alerts');
  const unread = alert.readAt === null;
  return (
    <li className={unread ? 'alert-item alert-item--unread' : 'alert-item'}>
      <div className="alert-item__body">
        <span className="alert-item__state">{unread ? t('list.unread') : t('list.read')}</span>
        <p className="alert-item__text">{text}</p>
        <time className="muted small" dateTime={alert.openedAt}>
          {formatDateTime(alert.openedAt)}
        </time>
      </div>
      <div className="alert-item__actions">
        {/* Opening marks the alert as read, and the link still works if marking fails. */}
        <Link to={alert.link} className="button secondary" onClick={() => unread && onMark([alert.id])}>
          {t('list.open')}
        </Link>
        {unread && (
          <Button variant="secondary" onClick={() => onMark([alert.id])}>
            {t('list.markRead')}
          </Button>
        )}
      </div>
    </li>
  );
}
