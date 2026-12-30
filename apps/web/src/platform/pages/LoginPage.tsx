import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trans, useTranslation } from 'react-i18next';
import { api, ApiError, type Me } from '../../lib/api';
import { installationLocale, type PublicInstance } from '../../lib/installation';
import { Alert, Button, SelectField, problemMessage } from '../../ui';
import { BrandLogo } from '../../ui/BrandLogo';
import { queryKeys } from '../../lib/query-keys';

/** `/#convite=<token>`: the fragment never reaches a server or its logs. */
const inviteFromUrl = () => /^#convite=([A-Za-z0-9_-]{20,100})$/.exec(window.location.hash)?.[1] ?? null;
// UI-023: a `#convite=` with an invalid format is ignored, but the user is told so.
const inviteFromUrlIsMalformed = () => window.location.hash.startsWith('#convite=') && inviteFromUrl() === null;

interface InvitePreview {
  householdName: string;
  personName: string | null;
  email: string | null;
}

export function LoginPage() {
  const { t } = useTranslation('login');
  const queryClient = useQueryClient();
  const [inviteToken, setInviteToken] = useState(inviteFromUrl);
  const [inviteMalformed, setInviteMalformed] = useState(inviteFromUrlIsMalformed);
  const [mode, setMode] = useState<'login' | 'register'>(inviteToken ? 'register' : 'login');
  // A link pasted into a tab that is already open only changes the fragment: the page is not reloaded.
  useEffect(() => {
    const readInvite = () => {
      const token = inviteFromUrl();
      setInviteMalformed(inviteFromUrlIsMalformed());
      if (!token) return;
      setInviteToken(token);
      setMode('register');
    };
    window.addEventListener('hashchange', readInvite);
    return () => window.removeEventListener('hashchange', readInvite);
  }, []);
  const invite = useQuery<InvitePreview>({
    queryKey: queryKeys.invitePreview.one(inviteToken),
    queryFn: () => api.post<InvitePreview>('/auth/invites/preview', { token: inviteToken }),
    enabled: inviteToken !== null,
    retry: false,
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [householdName, setHouseholdName] = useState('');
  // Só usado no primeiro acesso (ADR-0048): a escolha do idioma da instalação.
  const [installLanguage, setInstallLanguage] = useState(installationLocale);
  const { data: pub } = useQuery<PublicInstance>({
    queryKey: queryKeys.instancePublic.all,
    queryFn: () => api.get<PublicInstance>('/instance/public'),
    retry: false,
  });
  // Enquanto não se sabe, mostra a opção (o servidor decide e recusa se estiver fechado).
  const registrationOpen = pub?.registrationOpen ?? true;

  const mutation = useMutation({
    mutationFn: async () => {
      if (mode === 'login') {
        return api.post<Me>('/auth/login', { email, password });
      }
      return api.post<Me>('/auth/register', {
        email,
        password,
        displayName,
        householdName: inviteToken ? undefined : householdName || undefined,
        inviteToken: inviteToken ?? undefined,
        language: pub?.firstAccess ? installLanguage : undefined,
      });
    },
    onSuccess: (data) => {
      // The token is spent: take it out of the address bar and history.
      if (inviteToken) window.history.replaceState(null, '', window.location.pathname);
      queryClient.setQueryData(queryKeys.me.all, data);
      void queryClient.invalidateQueries();
    },
  });

  const error = problemMessage(mutation.error);
  // Without an answer from the server nothing is known to be wrong with the fields.
  const refused = mutation.error instanceof ApiError;

  return (
    <div className="auth">
      <div className="auth__box">
        <BrandLogo size={44} className="auth__brand" />
        <h1 className="auth__title">{t('brand')}</h1>
        <p className="muted small auth__subtitle">
          {mode === 'login' ? t('subtitle.login') : inviteToken ? t('subtitle.invite') : t('subtitle.register')}
        </p>

        {inviteToken && mode === 'register' && invite.data && (
          <Alert tone="info">
            <Trans
              ns="login"
              i18nKey={invite.data.personName ? 'invite.summaryWithPerson' : 'invite.summary'}
              values={{ householdName: invite.data.householdName, personName: invite.data.personName }}
              components={{ strong: <strong /> }}
            />
            {invite.data.email && <p>{t('invite.useEmail', { email: invite.data.email })}</p>}
          </Alert>
        )}
        {inviteToken && mode === 'register' && invite.isError && (
          <Alert>{invite.error instanceof ApiError ? problemMessage(invite.error) : t('invite.checkError')}</Alert>
        )}

        {inviteMalformed && <Alert tone="warning">{t('invite.malformed')}</Alert>}

        {error && (
          <div id="login-error" className="alert alert--error" role="alert">
            {error}
          </div>
        )}

        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate();
          }}
        >
          {mode === 'register' && (
            <>
              <div className="field">
                <label htmlFor="displayName">{t('fields.name')}</label>
                <input id="displayName" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required autoComplete="name" />
              </div>
              {pub?.firstAccess && (
                <SelectField
                  label={t('fields.installationLanguage')}
                  value={installLanguage}
                  onChange={setInstallLanguage}
                  hint={t('installationLanguageHint')}
                >
                  {pub.supportedLanguages.map((code) => (
                    <option key={code} value={code}>
                      {t(`languageName.${code}`, { ns: 'common' })}
                    </option>
                  ))}
                </SelectField>
              )}
              <div className="field" hidden={Boolean(inviteToken)}>
                <label htmlFor="householdName">{t('fields.householdName')}</label>
                <input
                  id="householdName"
                  value={householdName}
                  onChange={(e) => setHouseholdName(e.target.value)}
                  placeholder={t('fields.householdPlaceholder')}
                />
              </div>
            </>
          )}

          <div className="field">
            <label htmlFor="email">{t('fields.email')}</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              aria-invalid={refused ? true : undefined}
              aria-describedby={error ? 'login-error' : undefined}
            />
          </div>

          <div className="field">
            <label htmlFor="password">{t('fields.passwordLabel')}</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={mode === 'register' ? 12 : undefined}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              aria-invalid={refused ? true : undefined}
              aria-describedby={
                [mode === 'register' ? 'password-hint' : null, error ? 'login-error' : null].filter(Boolean).join(' ') || undefined
              }
            />
            {mode === 'register' && (
              <span id="password-hint" className="small muted">
                {t('passwordHint')}
              </span>
            )}
          </div>

          <Button type="submit" className="auth__submit" busy={mutation.isPending} busyLabel={t('submit.pending')}>
            {mode === 'login' ? t('submit.login') : t('submit.register')}
          </Button>
        </form>

        {!registrationOpen && !inviteToken && <p className="small muted auth__center">{t('registrationClosed')}</p>}
        {(registrationOpen || mode === 'register') && (
          <p className="small muted auth__center">
            {mode === 'login' ? t('switch.toRegister') : t('switch.toLogin')}{' '}
            <Button
              variant="secondary"
              className="auth__switch-action"
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                mutation.reset();
              }}
            >
              {mode === 'login' ? t('switch.toRegisterAction') : t('switch.toLoginAction')}
            </Button>
          </p>
        )}
      </div>
    </div>
  );
}
