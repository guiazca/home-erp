import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Me } from '../lib/api';

export function LoginPage() {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<'login' | 'register'>('login');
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
        householdName: householdName || undefined,
      });
    },
    onSuccess: (data) => {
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
          {mode === 'login' ? 'Entrar na sua casa' : 'Criar a sua casa'}
        </p>

        {error && (
          <div className="alert alert--error" role="alert">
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
              <div className="field">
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
              aria-describedby={mode === 'register' ? 'password-hint' : undefined}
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

        {!registrationOpen && (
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
