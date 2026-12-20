import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '../lib/api';
import { fieldErrorsOf } from '../lib/field-errors';
import { Alert, FormCard, TextField, useIsDirty } from '../ui';

export function ChangePassword() {
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [repeat, setRepeat] = useState('');
  const [mismatch, setMismatch] = useState(false);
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
    <section style={{ marginTop: 'var(--space-6)' }}>
      <FormCard dirty={dirty}
        title="Mudar a palavra-passe"
        hint="As outras sessões abertas terminam; esta continua."
        submitLabel="Mudar palavra-passe"
        pending={change.isPending}
        error={change.error}
        inlineFields={['currentPassword', 'newPassword']}
        onSubmit={() => {
          setMismatch(newPassword !== repeat);
          if (newPassword === repeat) change.mutate();
        }}
      >
        {mismatch && <Alert>As duas palavras-passe novas não são iguais.</Alert>}
        <div className="form-row">
          <TextField label="Palavra-passe atual" type="password" autoComplete="current-password" value={currentPassword} onChange={setCurrent} required error={fieldErrors.currentPassword} />
          <TextField label="Nova palavra-passe" type="password" autoComplete="new-password" minLength={12} value={newPassword} onChange={setNew} required hint="Mínimo de 12 caracteres." error={fieldErrors.newPassword} />
          <TextField label="Repetir a nova" type="password" autoComplete="new-password" minLength={12} value={repeat} onChange={setRepeat} required />
        </div>
      </FormCard>
      {change.isSuccess && (
        <p className="small muted" role="status">
          Palavra-passe alterada. Outras sessões terminadas: {change.data.otherSessionsEnded}.
        </p>
      )}
    </section>
  );
}
