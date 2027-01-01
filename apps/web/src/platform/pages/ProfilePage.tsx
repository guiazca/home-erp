import { ChangePassword } from './ChangePassword';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trans, useTranslation } from 'react-i18next';
import { api, type Me, type Preferences } from '../../lib/api';
import { Checkbox, FormCard, QueryState, SelectField, TextField, UnsavedChangesGuard } from '../../ui';
import { AvatarSection } from './AvatarSection';
import { InstallAppSection, type InstallChoice } from './InstallAppSection';
import { SessionsSection } from './SessionsSection';
import { queryKeys } from '../../lib/query-keys';
import { installationLocale, supportedLanguages } from '../../lib/installation';
import i18next from '../../i18n';

interface Profile {
  user: { email: string; displayName: string };
  preferences: Preferences;
  hasAvatar: boolean;
  /** First screens this user may choose; the server decides, from the role. */
  startPages: string[];
}

/** Label key of each start page in the shared registry (`@home-erp/module-registry`), by path. */
export const START_PAGE_LABELS: Record<string, string> = {
  '/': 'startPage.home',
  '/financeiro': 'startPage.dashboard',
  '/atencao': 'startPage.attention',
  '/calendario': 'startPage.calendar',
  '/transacoes': 'startPage.transactions',
  '/contas': 'startPage.accounts',
  '/beneficios': 'startPage.benefitCards',
  '/orcamento': 'startPage.budget',
  '/relatorio': 'startPage.monthlyReport',
  '/contratos': 'startPage.contracts',
  '/importar': 'startPage.import',
  '/acompanhamento-precos': 'startPage.priceTracking',
};

/** A menu entry the person may hide, already translated by the app that owns the registry. */
export interface MenuChoice {
  id: string;
  label: string;
}

interface ProfilePageProps {
  me: Me;
  menuModules: MenuChoice[];
  installChoices?: readonly InstallChoice[];
  /** Where this app starts, from the shell: an installed app has its own folder. */
  root?: string;
}

export function ProfilePage({ me, menuModules, installChoices = [], root }: ProfilePageProps) {
  const { t } = useTranslation('profile');
  const profile = useQuery<Profile>({ queryKey: queryKeys.profile.all, queryFn: () => api.get<Profile>('/profile') });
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
            <ModulesForm me={me} choices={menuModules} hidden={data.preferences.hiddenModules ?? []} />
          </>
        )}
      </QueryState>
      <InstallAppSection choices={installChoices} />
      <ChangePassword />
      <SessionsSection root={root} />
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
    currency: p.currency ?? '',
    timezone: p.timezone ?? '',
    startPage: p.startPage ?? '',
    language: p.language ?? '',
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
          currency: values.currency || null,
          timezone: values.timezone || null,
          startPage: values.startPage || null,
          // Only a change is sent: an old choice the API no longer accepts (en-GB) would refuse the whole form.
          ...(values.language === saved.language ? {} : { language: values.language || null }),
        },
      }),
    onSuccess: (_data, values) => {
      setSaved(values);
      for (const queryKey of [queryKeys.me.all, queryKeys.profile.all, queryKeys.people.all])
        void queryClient.invalidateQueries({ queryKey });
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
          <SelectField
            label={t('language.label')}
            value={f.language}
            onChange={set('language')}
            hint={t('language.hint')}
            disabled={me.readOnly}
          >
            <option value="">{t('language.installation', { locale: installationLocale() })}</option>
            {supportedLanguages().map((code) => (
              <option key={code} value={code}>
                {i18next.t(`languageName.${code}`, { ns: 'common' })}
              </option>
            ))}
          </SelectField>
          <TextField
            label={t('country.label')}
            value={f.country}
            onChange={set('country')}
            disabled={me.readOnly}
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
            disabled={me.readOnly}
            maxLength={3}
            pattern="[A-Za-z]{3}"
            placeholder={me.household.baseCurrency}
            hint={t('currency.hint')}
          />
          <TextField
            label={t('timezone.label')}
            value={f.timezone}
            onChange={set('timezone')}
            disabled={me.readOnly}
            maxLength={60}
            placeholder={me.household.timezone}
            hint={t('timezone.hint')}
          />
          <SelectField label={t('startPage.label')} value={f.startPage} onChange={set('startPage')} disabled={me.readOnly}>
            <option value="">{t('startPage.home')}</option>
            {profile.startPages
              .filter((path) => path !== '/')
              .map((path) => (
                <option key={path} value={path}>
                  {/* An unmapped path shows its own path, not the dashboard's name (WEB-13-16). */}
                  {START_PAGE_LABELS[path] ? t(START_PAGE_LABELS[path]) : path}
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

/**
 * Which menu modules the person sees. Hiding removes the entry only: the server decides
 * access, so nothing here grants or takes away a screen. The settings page is left out
 * because it belongs to the installation, and the profile page is always kept.
 */
function ModulesForm({ choices, hidden }: { me: Me; choices: MenuChoice[]; hidden: string[] }) {
  const { t } = useTranslation('profile');
  const queryClient = useQueryClient();
  const initial = hidden;
  const [hiddenNow, setHiddenNow] = useState<string[]>(initial);
  // Last list the server accepted: the form is dirty while it differs from it.
  const [saved, setSaved] = useState<string[]>(initial);
  const dirty = JSON.stringify(hiddenNow) !== JSON.stringify(saved);
  const toggle = (id: string, visible: boolean) =>
    setHiddenNow(visible ? hiddenNow.filter((x) => x !== id) : [...hiddenNow.filter((x) => x !== id), id]);
  const save = useMutation({
    mutationFn: (ids: string[]) => api.patch('/profile', { preferences: { hiddenModules: ids } }),
    onSuccess: (_data, ids) => {
      setSaved(ids);
      for (const queryKey of [queryKeys.me.all, queryKeys.profile.all]) void queryClient.invalidateQueries({ queryKey });
    },
  });

  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <FormCard
        title={t('modules.title')}
        hint={t('modules.hint')}
        submitLabel={t('modules.save')}
        dirty={dirty}
        pending={save.isPending}
        error={save.error}
        onSubmit={() => save.mutate(hiddenNow)}
      >
        <div className="form-row">
          {choices.map((m) => (
            <Checkbox key={m.id} label={m.label} checked={!hiddenNow.includes(m.id)} onChange={(visible) => toggle(m.id, visible)} />
          ))}
        </div>
      </FormCard>
      {save.isSuccess && (
        <p className="small muted" role="status">
          {t('modules.saved')}
        </p>
      )}
    </>
  );
}
