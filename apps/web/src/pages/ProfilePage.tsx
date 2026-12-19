import { ChangePassword } from './ChangePassword';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Me, type Preferences } from '../lib/api';
import { FormCard, QueryState, SelectField, TextField, UnsavedChangesGuard } from '../ui';

interface Profile {
  user: { email: string; displayName: string };
  preferences: Preferences;
}

export const START_PAGE_LABELS: Record<string, string> = {
  '/': 'Dashboard',
  '/atencao': 'Precisa de atenção',
  '/calendario': 'Calendário',
  '/transacoes': 'Transações',
  '/contas': 'Contas',
  '/beneficios': 'Cartões alimentação',
  '/orcamento': 'Orçamento',
  '/relatorio': 'Relatório mensal',
  '/contratos': 'Contratos',
};

export function ProfilePage({ me }: { me: Me }) {
  const profile = useQuery<Profile>({ queryKey: ['profile'], queryFn: () => api.get<Profile>('/profile') });
  return (
    <>
      <div className="page-header">
        <h1>O meu perfil</h1>
      </div>
      <QueryState query={profile}>{(data) => <ProfileForm me={me} profile={data} />}</QueryState>
      <ChangePassword />
    </>
  );
}

function ProfileForm({ me, profile }: { me: Me; profile: Profile }) {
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
        title="Preferências pessoais"
        hint={
          <>
            Entrou como <strong>{profile.user.email}</strong>. Estas escolhas são só suas: não alteram a moeda base do agregado (
            {me.household.baseCurrency}), o fuso do agregado nem a moeda de nenhum registo.
          </>
        }
        pending={save.isPending}
        error={save.error}
        onSubmit={() => save.mutate(f)}
      >
        <div className="form-row">
          <TextField label="Nome de apresentação" value={f.displayName} onChange={set('displayName')} required maxLength={100} disabled={me.readOnly} hint={me.readOnly ? 'Com acesso só de leitura, o nome é alterado por quem gere a casa.' : undefined} />
          <SelectField label="Formato de números e datas" value={f.language} onChange={set('language')} hint="A aplicação está apenas em português.">
            <option value="">O do agregado ({me.household.locale})</option>
            <option value="pt-PT">Português (Portugal)</option>
            <option value="pt-BR">Português (Brasil)</option>
            <option value="en-GB">Inglês (Reino Unido)</option>
          </SelectField>
          <TextField label="País" value={f.country} onChange={set('country')} maxLength={2} pattern="[A-Za-z]{2}" placeholder="PT" />
        </div>
        <div className="form-row">
          <TextField label="Moeda preferida" value={f.currency} onChange={set('currency')} maxLength={3} pattern="[A-Za-z]{3}" placeholder={me.household.baseCurrency} hint="Sugerida ao criar contas e cartões." />
          <TextField label="Fuso horário" value={f.timezone} onChange={set('timezone')} maxLength={60} placeholder={me.household.timezone} hint="O calendário usa o fuso do agregado." />
          <SelectField label="Página inicial" value={f.startPage} onChange={set('startPage')}>
            <option value="">Dashboard</option>
            {Object.entries(START_PAGE_LABELS)
              .filter(([path]) => path !== '/')
              .map(([path, label]) => (
                <option key={path} value={path}>
                  {label}
                </option>
              ))}
          </SelectField>
        </div>
      </FormCard>
      {save.isSuccess && (
        <p className="small muted" role="status">
          Guardado.
        </p>
      )}
    </>
  );
}
