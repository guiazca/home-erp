import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError, type InstanceInfo, type Me } from '../../lib/api';
import { applyInstallation } from '../../lib/installation';
import { canWrite } from '../../lib/permissions';
import { Alert, Badge, Button, EmptyState, Loading, SelectField } from '../../ui';

/**
 * Configurações → Utilizadores. O cadastro público só pode ser alterado pelo
 * administrador da INSTÂNCIA (decidido pela API), não por qualquer proprietário
 * de um household.
 */
export function UsersSettingsPage({ me }: { me: Me }) {
  const { t } = useTranslation();
  const writable = canWrite(me);
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useQuery<InstanceInfo>({
    queryKey: ['instance'],
    queryFn: () => api.get<InstanceInfo>('/instance'),
  });
  const toggle = useMutation({
    mutationFn: (open: boolean) => api.patch<InstanceInfo>('/instance/registration', { open }),
    onSuccess: (d) => {
      queryClient.setQueryData(['instance'], d);
      void queryClient.invalidateQueries({ queryKey: ['instance-public'] });
    },
  });
  const error = toggle.error instanceof ApiError ? toggle.error.problem : null;
  const [language, setLanguage] = useState<string | null>(null);
  const changeLanguage = useMutation({
    mutationFn: (next: string) => api.patch<InstanceInfo>('/instance/language', { language: next }),
    onSuccess: (d) => {
      // The screens that read the installation language follow it from the next request.
      applyInstallation(d);
      queryClient.setQueryData(['instance'], d);
      setLanguage(null);
    },
  });
  const languageError = changeLanguage.error instanceof ApiError ? changeLanguage.error.problem : null;

  return (
    <>
      <div className="page-header">
        <h1>
          {t('users.breadcrumb.root')} <span className="muted">›</span> {t('users.breadcrumb.page')}
        </h1>
      </div>
      {isLoading ? (
        <Loading label={t('users.loading')} />
      ) : isError || !data ? (
        <EmptyState title={t('users.loadError')} />
      ) : (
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
          {error && <Alert>{error.detail ?? error.title}</Alert>}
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
              {languageError && <Alert>{languageError.detail ?? languageError.title}</Alert>}
              {changeLanguage.isSuccess && <p className="small positive flush">{t('users.installationLanguage.saved')}</p>}
              <Button type="submit" busy={changeLanguage.isPending} busyLabel={t('users.installationLanguage.pending')}>
                {t('users.installationLanguage.submit')}
              </Button>
            </form>
          )}
        </div>
      )}
    </>
  );
}
