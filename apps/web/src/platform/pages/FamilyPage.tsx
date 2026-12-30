import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type InstanceInfo, type Me } from '../../lib/api';
import { civilDateOf, formatDate } from '../../lib/format';
import { canWrite } from '../../lib/permissions';
import { PersonSelect, usePeople, type Person } from '../../lib/people';
import {
  Alert,
  Badge,
  Button,
  DataTable,
  ErrorAlert,
  FormCard,
  QueryState,
  SelectField,
  TextField,
  useIsDirty,
  useSavedBaseline,
} from '../../ui';
import { AccessSection, ROLE_LABEL_KEYS } from './AccessSection';
import { queryKeys } from '../../lib/query-keys';

interface Invite {
  id: string;
  email: string | null;
  person: { id: string; displayName: string } | null;
  expiresAt: string;
  role: string;
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED';
}

const INVITE_TONE: Record<Invite['status'], 'info' | 'positive' | 'neutral'> = {
  PENDING: 'info',
  ACCEPTED: 'positive',
  EXPIRED: 'neutral',
  REVOKED: 'neutral',
};

const INVITE_LABEL_KEY: Record<Invite['status'], string> = {
  PENDING: 'invites.statusPending',
  ACCEPTED: 'invites.statusAccepted',
  EXPIRED: 'invites.statusExpired',
  REVOKED: 'invites.statusRevoked',
};

/**
 * Pessoas do agregado, com ou sem acesso à aplicação. Todos os membros com
 * acesso continuam a ver tudo o que é do agregado.
 */
export function FamilyPage({ me }: { me: Me }) {
  const { t } = useTranslation('family');
  // Access and invitations are written on the server (ADR-0020): read-only members only read them.
  const writable = canWrite(me);
  const people = usePeople();
  const instance = useQuery<InstanceInfo>({ queryKey: queryKeys.instance.all, queryFn: () => api.get<InstanceInfo>('/instance') });
  const [editing, setEditing] = useState<Person | 'new' | null>(null);
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.people.all });
  const toggle = useMutation({
    mutationFn: (p: Person) => api.patch(`/people/${p.id}`, { isActive: !p.isActive }),
    onSuccess: refresh,
  });

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
        {writable && (
          <Button onClick={() => setEditing(editing === 'new' ? null : 'new')} aria-expanded={editing === 'new'}>
            {t('newPerson')}
          </Button>
        )}
      </div>
      <p className="muted small">{t('intro')}</p>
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
              caption={t('people.caption')}
              rows={list}
              rowKey={(p) => p.id}
              rowClassName={(p) => (p.isActive ? undefined : 'row--archived')}
              columns={[
                {
                  header: t('people.person'),
                  cell: (p) => (
                    <>
                      <strong>{p.displayName}</strong> {p.isMe && <Badge tone="info">{t('people.me')}</Badge>}{' '}
                      {!p.isActive && <Badge tone="warning">{t('people.archived')}</Badge>}
                      {p.relationship && <div className="small muted">{p.relationship}</div>}
                    </>
                  ),
                },
                {
                  header: t('people.access'),
                  cell: (p) => (p.hasLogin ? t('people.withAccess') : p.accessRevoked ? t('people.accessRevoked') : t('people.noAccess')),
                },
                {
                  header: t('people.heldBy'),
                  cell: (p) => t('people.heldSummary', { accounts: p.heldAccounts, contracts: p.contracts }),
                },
                {
                  header: t('people.actions'),
                  cell: (p) => (
                    <div className="row">
                      {writable && (
                        <Button
                          variant="secondary"
                          onClick={() => setEditing(p)}
                          aria-label={t('people.editPerson', { name: p.displayName })}
                        >
                          {t('people.edit')}
                        </Button>
                      )}
                      {writable && !p.hasLogin && !p.accessRevoked && (
                        <Button variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate(p)}>
                          {p.isActive ? t('people.archive') : t('people.reactivate')}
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
  const { t } = useTranslation('family');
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
    <FormCard
      dirty={dirty}
      title={person ? t('personForm.editTitle') : t('personForm.newTitle')}
      pending={save.isPending}
      error={save.error}
      onSubmit={() => save.mutate()}
      onCancel={onCancel}
    >
      <div className="form-row">
        <TextField
          label={t('personForm.name')}
          value={displayName}
          onChange={setName}
          required
          maxLength={100}
          disabled={nameLocked}
          hint={nameLocked ? t('personForm.nameLockedHint') : undefined}
        />
        <TextField
          label={t('personForm.relationship')}
          value={relationship}
          onChange={setRelationship}
          maxLength={40}
          placeholder={t('personForm.relationshipPlaceholder')}
        />
      </div>
    </FormCard>
  );
}

function Invites({ writable }: { writable: boolean }) {
  const { t } = useTranslation('family');
  const queryClient = useQueryClient();
  // Invitations page by page (DE-12): every invitation of the household stays reachable.
  const invites = useInfiniteQuery({
    queryKey: queryKeys.invites.all,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api.get<{ items: Invite[]; nextCursor: string | null }>(pageParam ? `/invites?cursor=${encodeURIComponent(pageParam)}` : '/invites'),
    getNextPageParam: (last) => last.nextCursor,
  });
  const inviteList = invites.data?.pages.flatMap((p) => p.items);
  const people = usePeople();
  const [personId, setPersonId] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('MEMBER');
  const [link, setLink] = useState<string | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.invites.all });

  const { dirty, markSaved } = useSavedBaseline([personId, email, role]);
  const create = useMutation({
    mutationFn: (_sentRole: string) =>
      api.post<{ token: string }>('/invites', { personId: personId || undefined, email: email || undefined, role }),
    onSuccess: (r, sentRole) => {
      // The token only exists here; it travels in the fragment, which is never sent to a server.
      setLink(`${window.location.origin}/#convite=${r.token}`);
      setEmail('');
      setPersonId('');
      // The access level stays for the next invite: saved, not pending (#619).
      markSaved(['', '', sentRole]);
      refresh();
    },
  });
  const revoke = useMutation({ mutationFn: (id: string) => api.post(`/invites/${id}/revoke`), onSuccess: refresh });
  const withLogin = new Set((people.data ?? []).filter((p) => p.hasLogin).map((p) => p.id));

  return (
    <section className="family-invites" aria-labelledby="invites-title">
      <h2 id="invites-title">{t('invites.title')}</h2>
      <p className="small muted">{t('invites.intro')}</p>
      {writable && (
        <FormCard
          dirty={dirty}
          title={t('invites.newInvite')}
          submitLabel={t('invites.create')}
          pending={create.isPending}
          error={create.error}
          onSubmit={() => create.mutate(role)}
        >
          <div className="form-row">
            <PersonSelect
              label={t('invites.forPerson')}
              value={personId}
              onChange={setPersonId}
              emptyLabel={t('invites.newPersonOption')}
              hint={withLogin.has(personId) ? t('invites.alreadyHasAccess') : undefined}
            />
            <TextField label={t('invites.onlyEmail')} type="email" value={email} onChange={setEmail} />
            <SelectField label={t('invites.permission')} value={role} onChange={setRole} hint={t('invites.permissionHint')}>
              {Object.entries(ROLE_LABEL_KEYS).map(([value, key]) => (
                <option key={value} value={value}>
                  {t(key)}
                </option>
              ))}
            </SelectField>
          </div>
        </FormCard>
      )}
      {link && (
        <Alert tone="info">
          <p className="flush">
            <strong>{t('invites.copyNow')}</strong> {t('invites.linkNotShownAgain')}
          </p>
          <input aria-label={t('invites.linkLabel')} readOnly value={link} onFocus={(e) => e.target.select()} />
        </Alert>
      )}
      <ErrorAlert error={revoke.error} />
      <QueryState query={{ data: inviteList, isError: invites.isError, error: invites.error }}>
        {(list) =>
          list.length === 0 ? (
            <p className="small muted">{t('invites.empty')}</p>
          ) : (
            <section className="card">
              <DataTable
                caption={t('invites.caption')}
                rows={list}
                rowKey={(i) => i.id}
                columns={[
                  { header: t('invites.recipient'), cell: (i) => i.person?.displayName ?? i.email ?? t('invites.newPersonCell') },
                  { header: t('people.access'), cell: (i) => t(i.role === 'VIEWER' ? ROLE_LABEL_KEYS.VIEWER : ROLE_LABEL_KEYS.MEMBER) },
                  { header: t('invites.validUntil'), cell: (i) => formatDate(civilDateOf(i.expiresAt)) },
                  {
                    header: t('invites.status'),
                    cell: (i) => <Badge tone={INVITE_TONE[i.status]}>{t(INVITE_LABEL_KEY[i.status])}</Badge>,
                  },
                  {
                    header: t('people.actions'),
                    cell: (i) =>
                      writable && i.status === 'PENDING' ? (
                        <Button variant="secondary" onClick={() => revoke.mutate(i.id)} disabled={revoke.isPending}>
                          {t('invites.revoke')}
                        </Button>
                      ) : null,
                  },
                ]}
              />
              {invites.hasNextPage && (
                <Button variant="secondary" onClick={() => void invites.fetchNextPage()} disabled={invites.isFetchingNextPage}>
                  {t('invites.showMore')}
                </Button>
              )}
            </section>
          )
        }
      </QueryState>
    </section>
  );
}
