import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { fieldErrorsOf } from '../../lib/field-errors';
import { Alert, FormCard, TextField, useIsDirty } from '../../ui';

export function ChangePassword() {
  const { t } = useTranslation('profile');
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [repeat, setRepeat] = useState('');
  // The mismatch shows after a submit attempt and follows the fields until they agree (WEB-13-15).
  const [attempted, setAttempted] = useState(false);
  const mismatch = attempted && newPassword !== repeat;
  const change = useMutation({
    mutationFn: () => api.post<{ otherSessionsEnded: number }>('/auth/password', { currentPassword, newPassword }),
    onSuccess: () => {
      setCurrent('');
      setNew('');
      setRepeat('');
    },
  });

  const dirty = useIsDirty([currentPassword, newPassword, repeat]);
  const fieldErrors = fieldErrorsOf(change.error);
  return (
    <section className="section-gap">
      <FormCard
        dirty={dirty}
        title={t('password.title')}
        hint={t('password.hint')}
        submitLabel={t('password.submit')}
        pending={change.isPending}
        error={change.error}
        inlineFields={['currentPassword', 'newPassword']}
        onSubmit={() => {
          setAttempted(true);
          if (newPassword === repeat) change.mutate();
        }}
      >
        {mismatch && <Alert>{t('password.mismatch')}</Alert>}
        <div className="form-row">
          <TextField
            label={t('password.current')}
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={setCurrent}
            required
            error={fieldErrors.currentPassword}
          />
          <TextField
            label={t('password.new')}
            type="password"
            autoComplete="new-password"
            minLength={12}
            value={newPassword}
            onChange={setNew}
            required
            hint={t('password.newHint')}
            error={fieldErrors.newPassword}
          />
          <TextField
            label={t('password.repeat')}
            type="password"
            autoComplete="new-password"
            minLength={12}
            value={repeat}
            onChange={setRepeat}
            required
          />
        </div>
      </FormCard>
      {change.isSuccess && (
        <p className="small muted" role="status">
          {t('password.changed', { sessions: change.data.otherSessionsEnded })}
        </p>
      )}
    </section>
  );
}
