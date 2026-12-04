import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Me } from '../lib/api';

/** `/#convite=<token>`: the fragment never reaches a server or its logs. */
const inviteFromUrl = () => /^#convite=([A-Za-z0-9_-]{20,100})$/.exec(window.location.hash)?.[1] ?? null;

interface InvitePreview {
  householdName: string;
  personName: string | null;
  email: string | null;
}

export function LoginPage() {
  const queryClient = useQueryClient();
  const [inviteToken] = useState(inviteFromUrl);
  // UI-023: a `#convite=` with an invalid format is ignored, but the user is told so.
  const [inviteMalformed] = useState(() => window.location.hash.startsWith('#convite=') && inviteFromUrl() === null);
  const [mode, setMode] = useState<'login' | 'register'>(inviteToken ? 'register' : 'login');
  const invite = useQuery<InvitePreview>({
    queryKey: ['invite-preview', inviteToken],
    queryFn: () => api.post<InvitePreview>('/auth/invites/preview', { token: inviteToken }),
    enabled: inviteToken !== null,
    retry: false,
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [householdName, setHouseholdName] = useState('');
  const { data: pub } = useQuery<{ registrationOpen: boolean }>({
    queryKey: ['instance-public'],
    queryFn: () => api.get<{ registrationOpen: boolean }>('/instance/public'),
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
      });
    },
    onSuccess: (data) => {
      // The token is spent: take it out of the address bar and history.
      if (inviteToken) window.history.replaceState(null, '', window.location.pathname);
      queryClient.setQueryData(['me'], data);
      void queryClient.invalidateQueries();
    },
  });

  const error = mutation.error instanceof ApiError ? mutation.error.problem : null;

  return (
    <div className="auth">
      <div className="auth__box">
        <h1 style={{ marginBottom: 'var(--space-1)' }}>Home ERP</h1>
        <p className="muted small" style={{ marginTop: 0, marginBottom: 'var(--space-5)' }}>
          {mode === 'login' ? 'Entrar na sua casa' : inviteToken ? 'Aceitar o convite' : 'Criar a sua casa'}
        </p>

        {inviteToken && mode === 'register' && invite.data && (
          <div className="alert alert--info" role="status">
            Convite para <strong>{invite.data.householdName}</strong>
            {invite.data.personName ? `, como ${invite.data.personName}` : ''}.
            {invite.data.email ? ` Use o email ${invite.data.email}.` : ''}
          </div>
        )}
        {inviteToken && mode === 'register' && invite.isError && (
          <div className="alert alert--error" role="alert">
            {invite.error instanceof ApiError ? (invite.error.problem.detail ?? invite.error.problem.title) : 'Não foi possível verificar o convite.'}
          </div>
        )}

        {inviteMalformed && (
          <div className="alert alert--warning" role="status">
            O convite não é válido. Peça um novo link ao administrador da casa, ou entre com a sua conta.
          </div>
        )}

        {error && (
          <div id="login-error" className="alert alert--error" role="alert">
            {error.detail ?? error.title}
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
                <label htmlFor="displayName">O seu nome</label>
                <input
                  id="displayName"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                  autoComplete="name"
                />
              </div>
              <div className="field" hidden={Boolean(inviteToken)}>
                <label htmlFor="householdName">Nome da casa (opcional)</label>
                <input
                  id="householdName"
                  value={householdName}
                  onChange={(e) => setHouseholdName(e.target.value)}
                  placeholder="Casa Silva"
                />
              </div>
            </>
          )}

          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'login-error' : undefined}
            />
          </div>

          <div className="field">
            <label htmlFor="password">Palavra-passe</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={mode === 'register' ? 12 : undefined}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              aria-invalid={error ? true : undefined}
              aria-describedby={[mode === 'register' ? 'password-hint' : null, error ? 'login-error' : null].filter(Boolean).join(' ') || undefined}
            />
            {mode === 'register' && (
              <span id="password-hint" className="small muted">
                Mínimo de 12 caracteres.
              </span>
            )}
          </div>

          <button type="submit" disabled={mutation.isPending} style={{ width: '100%' }}>
            {mutation.isPending ? 'A processar…' : mode === 'login' ? 'Entrar' : 'Criar conta'}
          </button>
        </form>

        {!registrationOpen && !inviteToken && (
          <p className="small muted" style={{ textAlign: 'center', marginTop: 'var(--space-4)' }}>
            O registo de novos utilizadores está fechado. Peça ao administrador da instância.
          </p>
        )}
        {(registrationOpen || mode === 'register') && (
        <p className="small muted" style={{ textAlign: 'center', marginTop: 'var(--space-4)' }}>
          {mode === 'login' ? 'Ainda não tem conta? ' : 'Já tem conta? '}
          <button
            type="button"
            className="secondary"
            style={{ padding: '2px 8px' }}
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              mutation.reset();
            }}
          >
            {mode === 'login' ? 'Criar' : 'Entrar'}
          </button>
        </p>
        )}
      </div>
    </div>
  );
}
