import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { canInstall, isInstalled, promptInstall, subscribeInstall } from '../../lib/install-prompt';
import { Button } from '../../ui';

/** How to install the app on this device. Browsers without the install offer get the steps instead. */
export function InstallAppSection() {
  const { t } = useTranslation('profile');
  const available = useSyncExternalStore(subscribeInstall, canInstall);

  return (
    <section className="section-gap" aria-labelledby="install-title">
      <h2 id="install-title">{t('install.title')}</h2>
      {isInstalled() ? (
        <p className="small muted">{t('install.installed')}</p>
      ) : (
        <>
          <p className="small muted">{t('install.hint')}</p>
          {available && <Button onClick={() => void promptInstall()}>{t('install.button')}</Button>}
          <ul className="small">
            <li>{t('install.iphone')}</li>
            <li>{t('install.android')}</li>
          </ul>
          {!window.isSecureContext && <p className="small">{t('install.insecure')}</p>}
        </>
      )}
    </section>
  );
}
