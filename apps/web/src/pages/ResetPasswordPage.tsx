import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '../lib/api';
import { fieldErrorsOf } from '../lib/field-errors';
import { Alert, FormCard, TextField } from '../ui';

/** `/#recuperar=<token>`: the fragment never reaches a server or its logs. */
export const resetTokenFromUrl = (): string | null => /^#recuperar=([A-Za-z0-9_-]{20,100})$/.exec(window.location.hash)?.[1] ?? null;

export function ResetPasswordPage({ token }: { token: string }) {
  const [newPassword, setNew] = useState('');
  const [repeat, setRepeat] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const reset = useMutation({
    mutationFn: () => api.post('/auth/password-reset', { token, newPassword }),
    // The link is spent: take it out of the address bar and history.
    onSuccess: () => window.history.replaceState(null, '', window.location.pathname),
  });

  return (
    <div className="auth">
      <div className="auth__box">
        <h1 style={{ marginBottom: 'var(--space-5)' }}>Recuperar a palavra-passe</h1>
        {reset.isSuccess ? (
          <Alert tone="info">
            <p style={{ marginTop: 0 }}>Palavra-passe definida. Todas as sessões anteriores terminaram.</p>
            <a className="button" href="/" onClick={() => window.location.assign('/')}>
              Entrar
            </a>
          </Alert>
        ) : (
          <FormCard
            title="Escolha a nova palavra-passe"
            submitLabel="Definir palavra-passe"
            pending={reset.isPending}
            error={reset.error}
            inlineFields={['newPassword']}
            onSubmit={() => {
              setMismatch(newPassword !== repeat);
              if (newPassword === repeat) reset.mutate();
            }}
          >
            {mismatch && <Alert>As duas palavras-passe não são iguais.</Alert>}
            <TextField label="Nova palavra-passe" type="password" autoComplete="new-password" minLength={12} value={newPassword} onChange={setNew} required hint="Mínimo de 12 caracteres." error={fieldErrorsOf(reset.error).newPassword} />
            <TextField label="Repetir a nova" type="password" autoComplete="new-password" minLength={12} value={repeat} onChange={setRepeat} required />
          </FormCard>
        )}
      </div>
    </div>
  );
}
