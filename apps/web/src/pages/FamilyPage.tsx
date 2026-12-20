import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type InstanceInfo, type Me } from '../lib/api';
import { canWrite } from '../lib/permissions';
import { PersonSelect, usePeople, type Person } from '../lib/people';
import { Button, DataTable, ErrorAlert, FormCard, QueryState, SelectField, TextField, useIsDirty } from '../ui';
import { AccessSection, ROLE_LABELS } from './AccessSection';

interface Invite {
  id: string;
  email: string | null;
  person: { id: string; displayName: string } | null;
  expiresAt: string;
  role: string;
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED';
}

const INVITE_STATUS: Record<Invite['status'], { label: string; badge: string }> = {
  PENDING: { label: 'Por usar', badge: 'badge--info' },
  ACCEPTED: { label: 'Usado', badge: 'badge--positive' },
  EXPIRED: { label: 'Expirado', badge: 'badge--neutral' },
  REVOKED: { label: 'Anulado', badge: 'badge--neutral' },
};

/**
 * Pessoas do agregado, com ou sem acesso à aplicação. Todos os membros com
 * acesso continuam a ver tudo o que é do agregado.
 */
export function FamilyPage({ me }: { me: Me }) {
  // Access and invitations are written on the server (ADR-0020): read-only members only read them.
  const writable = canWrite(me);
  const people = usePeople();
  const instance = useQuery<InstanceInfo>({ queryKey: ['instance'], queryFn: () => api.get<InstanceInfo>('/instance') });
  const [editing, setEditing] = useState<Person | 'new' | null>(null);
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['people'] });
  const toggle = useMutation({
    mutationFn: (p: Person) => api.patch(`/people/${p.id}`, { isActive: !p.isActive }),
    onSuccess: refresh,
  });

  return (
    <>
      <div className="page-header">
        <h1>Família</h1>
        {writable && (
          <Button onClick={() => setEditing(editing === 'new' ? null : 'new')} aria-expanded={editing === 'new'}>
            Nova pessoa
          </Button>
        )}
      </div>
      <p className="muted small">
        Uma pessoa pode ser titular de contas, cartões, contratos ou despesas sem ter acesso à aplicação. Quem tem acesso vê
        todos os dados do agregado: filtrar por pessoa não esconde nada a ninguém.
      </p>
      <ErrorAlert error={toggle.error} />
      {editing && (
        <PersonForm
          key={editing === 'new' ? 'new' : editing.id}
          person={editing === 'new' ? null : editing}
          onDone={() => {
            setEditing(null);
            refresh();
          }}
          onCancel={() => setEditing(null)}
        />
      )}
      <QueryState query={people}>
        {(list) => (
          <section className="card">
            <DataTable
              caption="Pessoas do agregado"
              rows={list}
              rowKey={(p) => p.id}
              rowClassName={(p) => (p.isActive ? undefined : 'row--archived')}
              columns={[
                {
                  header: 'Pessoa',
                  cell: (p) => (
                    <>
                      <strong>{p.displayName}</strong> {p.isMe && <span className="badge badge--info">Eu</span>}{' '}
                      {!p.isActive && <span className="badge badge--warning">Arquivada</span>}
                      {p.relationship && <div className="small muted">{p.relationship}</div>}
                    </>
                  ),
                },
                { header: 'Acesso', cell: (p) => (p.hasLogin ? 'Com acesso' : p.accessRevoked ? 'Acesso retirado' : 'Sem acesso') },
                { header: 'Titular de', cell: (p) => `${p.heldAccounts} conta(s) · ${p.contracts} contrato(s)` },
                {
                  header: 'Ações',
                  cell: (p) => (
                    <div className="row">
                      {writable && (
                        <Button variant="secondary" onClick={() => setEditing(p)} aria-label={`Editar ${p.displayName}`}>
                          Editar
                        </Button>
                      )}
                      {writable && !p.hasLogin && !p.accessRevoked && (
                        <Button variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate(p)}>
                          {p.isActive ? 'Arquivar' : 'Reativar'}
                        </Button>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </section>
        )}
      </QueryState>
      {instance.data?.isInstanceAdmin && (
        <>
          <AccessSection writable={writable} />
          <Invites writable={writable} />
        </>
      )}
    </>
  );
}

function PersonForm({ person, onDone, onCancel }: { person: Person | null; onDone: () => void; onCancel: () => void }) {
  const [displayName, setName] = useState(person?.displayName ?? '');
  const [relationship, setRelationship] = useState(person?.relationship ?? '');
  const nameLocked = Boolean(person?.hasLogin && !person.isMe);
  const save = useMutation({
    mutationFn: () =>
      person
        ? api.patch(`/people/${person.id}`, { ...(nameLocked ? {} : { displayName }), relationship: relationship || null })
        : api.post('/people', { displayName, relationship: relationship || undefined }),
    onSuccess: onDone,
  });
  const dirty = useIsDirty([displayName, relationship]);
  return (
    <FormCard dirty={dirty} title={person ? 'Editar pessoa' : 'Nova pessoa'} pending={save.isPending} error={save.error} onSubmit={() => save.mutate()} onCancel={onCancel}>
      <div className="form-row">
        <TextField
          label="Nome"
          value={displayName}
          onChange={setName}
          required
          maxLength={100}
          disabled={nameLocked}
          hint={nameLocked ? 'Quem tem acesso altera o seu nome no próprio perfil.' : undefined}
        />
        <TextField label="Relação (opcional)" value={relationship} onChange={setRelationship} maxLength={40} placeholder="Cônjuge, filho…" />
      </div>
    </FormCard>
  );
}

function Invites({ writable }: { writable: boolean }) {
  const queryClient = useQueryClient();
  // Invitations page by page (DE-12): every invitation of the household stays reachable.
  const invites = useInfiniteQuery({
    queryKey: ['invites'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api.get<{ items: Invite[]; nextCursor: string | null }>(pageParam ? `/invites?cursor=${pageParam}` : '/invites'),
    getNextPageParam: (last) => last.nextCursor,
  });
  const inviteList = invites.data?.pages.flatMap((p) => p.items);
  const people = usePeople();
  const [personId, setPersonId] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('MEMBER');
  const [link, setLink] = useState<string | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['invites'] });

  const create = useMutation({
    mutationFn: () =>
      api.post<{ token: string }>('/invites', { personId: personId || undefined, email: email || undefined, role }),
    onSuccess: (r) => {
      // The token only exists here; it travels in the fragment, which is never sent to a server.
      setLink(`${window.location.origin}/#convite=${r.token}`);
      setEmail('');
      setPersonId('');
      refresh();
    },
  });
  const revoke = useMutation({ mutationFn: (id: string) => api.post(`/invites/${id}/revoke`), onSuccess: refresh });
  const withLogin = new Set((people.data ?? []).filter((p) => p.hasLogin).map((p) => p.id));

  const dirty = useIsDirty([personId, email, role]);
  return (
    <section style={{ marginTop: 'var(--space-6)' }} aria-labelledby="invites-title">
      <h2 id="invites-title">Convites</h2>
      <p className="small muted">
        Um convite serve uma única vez, vale 7 dias e funciona mesmo com o registo fechado. Quem o usar passa a ver todos os
        dados deste agregado. Entregue o link só à pessoa certa.
      </p>
      {writable && (
      <FormCard dirty={dirty} title="Novo convite" submitLabel="Criar convite" pending={create.isPending} error={create.error} onSubmit={() => create.mutate()}>
        <div className="form-row">
          <PersonSelect label="Para a pessoa (opcional)" value={personId} onChange={setPersonId} emptyLabel="Uma pessoa nova" hint={withLogin.has(personId) ? 'Essa pessoa já tem acesso.' : undefined} />
          <TextField label="Só este email (opcional)" type="email" value={email} onChange={setEmail} />
          <SelectField label="Permissão" value={role} onChange={setRole} hint="Pode ser alterada depois, em Acessos.">
            {Object.entries(ROLE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
        </div>
      </FormCard>
      )}
      {link && (
        <div className="alert alert--info" role="status">
          <p style={{ marginTop: 0 }}>
            <strong>Copie agora:</strong> o link não volta a ser mostrado.
          </p>
          <input aria-label="Link do convite" readOnly value={link} onFocus={(e) => e.target.select()} />
        </div>
      )}
      <ErrorAlert error={revoke.error} />
      <QueryState query={{ data: inviteList, isError: invites.isError, error: invites.error }}>
        {(list) =>
          list.length === 0 ? (
            <p className="small muted">Ainda não há convites.</p>
          ) : (
            <section className="card">
              <DataTable
                caption="Convites"
                rows={list}
                rowKey={(i) => i.id}
                columns={[
                  { header: 'Destinatário', cell: (i) => i.person?.displayName ?? i.email ?? 'Pessoa nova' },
                  { header: 'Permissão', cell: (i) => (i.role === 'VIEWER' ? ROLE_LABELS.VIEWER : ROLE_LABELS.MEMBER) },
                  { header: 'Válido até', cell: (i) => i.expiresAt.slice(0, 10) },
                  { header: 'Estado', cell: (i) => <span className={`badge ${INVITE_STATUS[i.status].badge}`}>{INVITE_STATUS[i.status].label}</span> },
                  {
                    header: 'Ações',
                    cell: (i) =>
                      writable && i.status === 'PENDING' ? (
                        <Button variant="secondary" onClick={() => revoke.mutate(i.id)} disabled={revoke.isPending}>
                          Anular
                        </Button>
                      ) : null,
                  },
                ]}
              />
              {invites.hasNextPage && (
                <Button variant="secondary" onClick={() => void invites.fetchNextPage()} disabled={invites.isFetchingNextPage}>
                  Mostrar mais convites
                </Button>
              )}
            </section>
          )
        }
      </QueryState>
    </section>
  );
}
