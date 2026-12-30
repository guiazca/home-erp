import { useTranslation } from 'react-i18next';
import { isInstalled } from '../../lib/install-prompt';

/** An app this device can install: the one of a module, or the whole app (`module` null). */
export interface InstallChoice {
  module: string | null;
  /** Address of its installation page. */
  href: string;
}

/** What can be installed on this device: the whole app, or one app per active module. */
export function InstallAppSection({ choices }: { choices: readonly InstallChoice[] }) {
  const { t } = useTranslation('profile');
  const { t: ta } = useTranslation('apps');

  return (
    <section className="section-gap" aria-labelledby="install-title">
      <h2 id="install-title">{t('install.title')}</h2>
      {isInstalled() ? (
        <p className="small muted">
          {t('install.installed')} {t('install.another')}
        </p>
      ) : (
        <>
          <p className="small muted">{t('install.choose')}</p>
          <ul>
            {choices.map(({ module, href }) => (
              <li key={href}>
                {/* Not a router link: the phone reads which app to install when the page loads. */}
                <a href={href}>{module ? ta(`names.${module}`, { defaultValue: module }) : t('install.full')}</a>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
