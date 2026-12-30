import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

/**
 * What a page of an application shows while that application is not active on the instance
 * (ADR-0060). `modulesHref` leaves an app installed for one module, which has no list of modules. The server already refuses its routes; this replaces a page full of refusals.
 */
export function AppNotActive({ app, canManage, modulesHref }: { app: string; canManage: boolean; modulesHref?: string }) {
  const { t } = useTranslation('apps');
  return (
    <>
      <div className="page-header">
        <h1>{t('notActive.title', { name: t(`names.${app}`, { defaultValue: app }) })}</h1>
      </div>
      <div className="card stack">
        <p className="flush">{t('notActive.body')}</p>
        {canManage ? (
          <p className="flush">
            {modulesHref ? <a href={modulesHref}>{t('notActive.manage')}</a> : <Link to="/">{t('notActive.manage')}</Link>}
          </p>
        ) : (
          <p className="small muted flush">{t('notActive.askAdmin')}</p>
        )}
      </div>
    </>
  );
}
