import { ChangePassword } from './ChangePassword';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trans, useTranslation } from 'react-i18next';
import { api, type Me, type Preferences } from '../../lib/api';
import { supportedLanguages } from '../../lib/installation';
import { FormCard, QueryState, SelectField, TextField, UnsavedChangesGuard } from '../../ui';
import { AvatarSection } from './AvatarSection';

interface Profile {
  user: { email: string; displayName: string };
  preferences: Preferences;
  hasAvatar: boolean;
  /** First screens this user may choose; the server decides, from the role. */
  startPages: string[];
}

/** Start pages the user can pick, by path. The label is a key of the «profile» catalog. */
export const START_PAGE_KEYS: Record<string, string> = {
  '/': 'startPage.dashboard',
  '/atencao': 'startPage.attention',
  '/calendario': 'startPage.calendar',
  '/transacoes': 'startPage.transactions',
  '/contas': 'startPage.accounts',
  '/beneficios': 'startPage.benefitCards',
  '/orcamento': 'startPage.budget',
  '/relatorio': 'startPage.monthlyReport',
  '/contratos': 'startPage.contracts',
  '/importar': 'startPage.import',
};

export function ProfilePage({ me }: { me: Me }) {
  const { t } = useTranslation('profile');
  const profile = useQuery<Profile>({ queryKey: ['profile'], queryFn: () => api.get<Profile>('/profile') });
  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>
      <QueryState query={profile}>
        {(data) => (
          <>
            <AvatarSection hasAvatar={data.hasAvatar} />
            <ProfileForm me={me} profile={data} />
          </>
        )}
      </QueryState>
      <ChangePassword />
    </>
  );
}

function ProfileForm({ me, profile }: { me: Me; profile: Profile }) {
  const { t } = useTranslation('profile');
  const queryClient = useQueryClient();
  const p = profile.preferences;
  const initial = {
    displayName: profile.user.displayName,
    country: p.country ?? '',
    language: p.language ?? '',
    currency: p.currency ?? '',
    timezone: p.timezone ?? '',
    startPage: p.startPage ?? '',
  };
  const [f, setF] = useState(initial);
  // Last values the server accepted: the form is dirty while it differs from them.
  const [saved, setSaved] = useState(initial);
  const dirty = JSON.stringify(f) !== JSON.stringify(saved);
  const set = (key: keyof typeof f) => (value: string) => setF({ ...f, [key]: value });
  const save = useMutation({
    mutationFn: (values: typeof f) =>
      api.patch('/profile', {
        displayName: values.displayName,
        preferences: {
          country: values.country || null,
          language: values.language || null,
          currency: values.currency || null,
          timezone: values.timezone || null,
          startPage: values.startPage || null,
        },
      }),
    onSuccess: (_data, values) => {
      setSaved(values);
      for (const key of ['me', 'profile', 'people', 'members']) void queryClient.invalidateQueries({ queryKey: [key] });
    },
  });

  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <FormCard
        title={t('form.title')}
        hint={
          <Trans
            ns="profile"
            i18nKey="form.hint"
            values={{ email: profile.user.email, baseCurrency: me.household.baseCurrency }}
            components={{ strong: <strong /> }}
          />
        }
        pending={save.isPending}
        error={save.error}
        onSubmit={() => save.mutate(f)}
      >
        <div className="form-row">
          <TextField
            label={t('displayName.label')}
            value={f.displayName}
            onChange={set('displayName')}
            required
            maxLength={100}
            disabled={me.readOnly}
            hint={me.readOnly ? t('displayName.readOnlyHint') : undefined}
          />
          <SelectField label={t('language.label')} value={f.language} onChange={set('language')} hint={t('language.hint')}>
            <option value="">{t('language.installation', { locale: me.household.locale })}</option>
            {supportedLanguages().map((code) => (
              <option key={code} value={code}>
                {t(`languageName.${code}`, { ns: 'common' })}
              </option>
            ))}
          </SelectField>
          <TextField
            label={t('country.label')}
            value={f.country}
            onChange={set('country')}
            maxLength={2}
            pattern="[A-Za-z]{2}"
            placeholder="PT"
          />
        </div>
        <div className="form-row">
          <TextField
            label={t('currency.label')}
            value={f.currency}
            onChange={set('currency')}
            maxLength={3}
            pattern="[A-Za-z]{3}"
            placeholder={me.household.baseCurrency}
            hint={t('currency.hint')}
          />
          <TextField
            label={t('timezone.label')}
            value={f.timezone}
            onChange={set('timezone')}
            maxLength={60}
            placeholder={me.household.timezone}
            hint={t('timezone.hint')}
          />
          <SelectField label={t('startPage.label')} value={f.startPage} onChange={set('startPage')}>
            <option value="">{t('startPage.dashboard')}</option>
            {profile.startPages
              .filter((path) => path !== '/')
              .map((path) => (
                <option key={path} value={path}>
                  {t(START_PAGE_KEYS[path] ?? 'startPage.dashboard')}
                </option>
              ))}
          </SelectField>
        </div>
      </FormCard>
      {save.isSuccess && (
        <p className="small muted" role="status">
          {t('form.saved')}
        </p>
      )}
    </>
  );
}
