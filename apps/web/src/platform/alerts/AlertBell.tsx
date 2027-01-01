import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { queryKeys } from '../../lib/query-keys';
import { listAlerts } from './api';
import { alertsInScope } from './scope';

/** How often the list is asked again while the window stays open. */
export const ALERTS_POLL_MS = 5 * 60_000;

/**
 * The bell on every screen: the number of unread alerts. If the list cannot be read, it says so and shows no
 * number, because a zero would pass for "nothing to read".
 */
export function AlertBell({ inScope }: { inScope: ((link: string) => boolean) | null }) {
  const { t } = useTranslation('alerts');
  const query = useQuery({
    queryKey: queryKeys.alerts.list,
    queryFn: listAlerts,
    refetchInterval: ALERTS_POLL_MS,
    refetchOnWindowFocus: true,
  });

  if (query.isError) {
    return (
      <Link to="/alertas" className="alert-bell alert-bell--unknown" aria-label={t('bell.unknown')} title={t('bell.unknown')}>
        <BellIcon />
      </Link>
    );
  }

  const unread = query.data ? alertsInScope(query.data.alerts, inScope).filter((a) => a.readAt === null).length : 0;
  const label = unread === 0 ? t('bell.label') : unread > 99 ? t('bell.many') : t('bell.count', { total: String(unread) });
  return (
    <Link to="/alertas" className="alert-bell" aria-label={label} title={label}>
      <BellIcon />
      {unread > 0 && (
        <span className="alert-bell__count" aria-hidden="true">
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Link>
  );
}

function BellIcon() {
  return (
    <svg
      className="alert-bell__icon"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}
