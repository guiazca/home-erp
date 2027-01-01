import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type InstanceInfo, type Me } from '../../lib/api';
import { applyInstallation } from '../../lib/installation';
import { canWrite } from '../../lib/permissions';
import { Badge, Button, ErrorAlert, QueryState, SelectField } from '../../ui';
import { queryKeys } from '../../lib/query-keys';

/**
 * Configurações → Utilizadores. O cadastro público só pode ser alterado pelo
 * administrador da INSTÂNCIA (decidido pela API), não por qualquer proprietário
 * de um household.
 */
export function UsersSettingsPage({ me }: { me: Me }) {
  const { t } = useTranslation();
  const writable = canWrite(me);
  const queryClient = useQueryClient();
  const instance = useQuery<InstanceInfo>({
    queryKey: queryKeys.instance.all,
    queryFn: () => api.get<InstanceInfo>('/instance'),
  });
  const toggle = useMutation({
    mutationFn: (open: boolean) => api.patch<InstanceInfo>('/instance/registration', { open }),
    onSuccess: (d) => {
      queryClient.setQueryData(queryKeys.instance.all, d);
      void queryClient.invalidateQueries({ queryKey: queryKeys.instancePublic.all });
    },
  });
  const [language, setLanguage] = useState<string | null>(null);
  const changeLanguage = useMutation({
    mutationFn: (next: string) => api.patch<InstanceInfo>('/instance/language', { language: next }),
    onSuccess: (d) => {
      // The screens that read the installation language follow it from the next request.
      applyInstallation(d);
      queryClient.setQueryData(queryKeys.instance.all, d);
      // `me.language` resolves to the installation's for who chose none: read it again, or the old one stays applied.
      void queryClient.invalidateQueries({ queryKey: queryKeys.me.all });
      setLanguage(null);
    },
  });

  return (
    <>
      <div className="page-header">
        <h1>
          {t('users.breadcrumb.root')} <span className="muted">›</span> {t('users.breadcrumb.page')}
        </h1>
      </div>
      <QueryState query={instance}>
        {(data) => (
          <div className="card stack">
            <div className="spread">
              <div>
                <h2 className="flush">{t('users.registration.title')}</h2>
                <p className="flush">
                  {t('users.registration.status')}{' '}
                  <Badge tone={data.registrationOpen ? 'warning' : 'positive'}>
                    {data.registrationOpen ? t('users.registration.open') : t('users.registration.closed')}
                  </Badge>
                </p>
              </div>
              {data.isInstanceAdmin && writable && (
                <Button
                  variant={data.registrationOpen ? 'primary' : 'secondary'}
                  disabled={toggle.isPending}
                  onClick={() => toggle.mutate(!data.registrationOpen)}
                >
                  {data.registrationOpen ? t('users.registration.close') : t('users.registration.reopen')}
                </Button>
              )}
            </div>
            <p className="small muted flush">
              {data.registrationOpen ? t('users.registration.openDescription') : t('users.registration.closedDescription')}
            </p>
            {!data.isInstanceAdmin && <p className="small negative flush">{t('users.registration.notInstanceAdmin')}</p>}
            <ErrorAlert error={toggle.error} />
            <p className="small muted flush">{t('users.instanceNote')}</p>
            {data.isInstanceAdmin && writable && (
              <form
                className="flush"
                onSubmit={(e) => {
                  e.preventDefault();
                  changeLanguage.mutate(language ?? data.language);
                }}
              >
                <SelectField
                  label={t('users.installationLanguage.label')}
                  value={language ?? data.language}
                  onChange={setLanguage}
                  hint={t('users.installationLanguage.hint')}
                >
                  {data.supportedLanguages.map((code) => (
                    <option key={code} value={code}>
                      {t(`languageName.${code}`, { ns: 'common' })}
                    </option>
                  ))}
                </SelectField>
                <p className="small muted flush">{t('users.installationLanguage.warning')}</p>
                <ErrorAlert error={changeLanguage.error} />
                {changeLanguage.isSuccess && <p className="small positive flush">{t('users.installationLanguage.saved')}</p>}
                <Button type="submit" busy={changeLanguage.isPending} busyLabel={t('users.installationLanguage.pending')}>
                  {t('users.installationLanguage.submit')}
                </Button>
              </form>
            )}
          </div>
        )}
      </QueryState>
    </>
  );
}
