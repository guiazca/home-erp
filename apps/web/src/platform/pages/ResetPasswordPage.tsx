import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { fieldErrorsOf } from '../../lib/field-errors';
import { Alert, FormCard, TextField } from '../../ui';

/** `/#recuperar=<token>`: the fragment never reaches a server or its logs. */
export const resetTokenFromUrl = (): string | null => /^#recuperar=([A-Za-z0-9_-]{20,100})$/.exec(window.location.hash)?.[1] ?? null;

export function ResetPasswordPage({ token }: { token: string }) {
  const { t } = useTranslation('resetPassword');
  const [newPassword, setNew] = useState('');
  const [repeat, setRepeat] = useState('');
  // The mismatch shows after a submit attempt and follows the fields until they agree (WEB-13-15).
  const [attempted, setAttempted] = useState(false);
  const mismatch = attempted && newPassword !== repeat;
  const reset = useMutation({
    mutationFn: () => api.post('/auth/password-reset', { token, newPassword }),
    // The link is spent: take it out of the address bar and history.
    onSuccess: () => window.history.replaceState(null, '', window.location.pathname),
  });

  return (
    <div className="auth">
      <div className="auth__box">
        <h1 className="auth__title auth__title--spaced">{t('title')}</h1>
        {reset.isSuccess ? (
          <Alert tone="info">
            <p style={{ marginTop: 0 }}>{t('done')}</p>
            <a className="button" href="/" onClick={() => window.location.assign('/')}>
              {t('enter')}
            </a>
          </Alert>
        ) : (
          <FormCard
            title={t('formTitle')}
            submitLabel={t('submit')}
            pending={reset.isPending}
            error={reset.error}
            inlineFields={['newPassword']}
            onSubmit={() => {
              setAttempted(true);
              if (newPassword === repeat) reset.mutate();
            }}
          >
            {mismatch && <Alert>{t('mismatch')}</Alert>}
            <TextField
              label={t('newPassword')}
              type="password"
              autoComplete="new-password"
              minLength={12}
              value={newPassword}
              onChange={setNew}
              required
              hint={t('hint')}
              error={fieldErrorsOf(reset.error).newPassword}
            />
            <TextField
              label={t('repeat')}
              type="password"
              autoComplete="new-password"
              minLength={12}
              value={repeat}
              onChange={setRepeat}
              required
            />
          </FormCard>
        )}
      </div>
    </div>
  );
}
