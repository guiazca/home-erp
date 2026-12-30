import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { canInstall, isInstalled, promptInstall, subscribeInstall } from '../../lib/install-prompt';
import { Button } from '../../ui';
import { AppSymbol } from './AppSymbol';

/**
 * How to install the app whose address this is: the one of `module`, or the whole app. Browsers without the install offer get the steps
 * instead. The phone installs what the open page declares, so each app has this page at its own
 * address, and the links to it load the page again.
 */
export function InstallAppPage({ module }: { module: string | null }) {
  const { t } = useTranslation('profile');
  const { t: ta } = useTranslation('apps');
  const available = useSyncExternalStore(subscribeInstall, canInstall);
  const name = module ? ta(`names.${module}`, { defaultValue: module }) : t('install.full');

  return (
    <>
      <div className="page-header">
        <h1>{t('install.pageTitle', { name })}</h1>
      </div>
      <div className="card stack">
        {module && <AppSymbol app={module} />}
        {isInstalled() ? (
          <p className="flush">{t('install.installed')}</p>
        ) : (
          <>
            <p className="flush">{t(module ? 'install.moduleHint' : 'install.hint', { name })}</p>
            {available && (
              <div>
                <Button onClick={() => void promptInstall()}>{t('install.button')}</Button>
              </div>
            )}
            <ul className="small flush">
              <li>{t('install.iphone')}</li>
              <li>{t('install.android')}</li>
            </ul>
            <p className="small muted flush">{t('install.signIn')}</p>
            {!window.isSecureContext && <p className="small flush">{t('install.insecure')}</p>}
            <p className="flush">
              <a href="/perfil">{t('install.back')}</a>
            </p>
          </>
        )}
      </div>
    </>
  );
}
