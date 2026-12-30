import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { formatTime } from '../../lib/format';
import { Alert, Button, ConfirmDialog, DataTable, ErrorAlert, QueryState } from '../../ui';
import { queryKeys } from '../../lib/query-keys';

export interface Member {
  membershipId: string;
  displayName: string;
  email: string;
  role: string;
  readOnly: boolean;
  revokedAt: string | null;
  isMe: boolean;
}

/** Catalog keys (family namespace) of each access level; FamilyPage shows the same labels. */
export const ROLE_LABEL_KEYS = { MEMBER: 'accessSection.roles.MEMBER', VIEWER: 'accessSection.roles.VIEWER' } as const;

/**
 * Who can get in (instance administrator only; the server enforces it). Changing
 * a level or withdrawing access applies to the person's next request.
 */
export function AccessSection({ writable }: { writable: boolean }) {
  const { t } = useTranslation('family');
  const queryClient = useQueryClient();
  const members = useQuery<Member[]>({ queryKey: queryKeys.accessMembers.all, queryFn: () => api.get<Member[]>('/members') });
  const [revoking, setRevoking] = useState<Member | null>(null);
  const [recovering, setRecovering] = useState<Member | null>(null);
  const [recovery, setRecovery] = useState<{ name: string; link: string; expiresAt: string } | null>(null);
  const refresh = () => {
    for (const queryKey of [queryKeys.accessMembers.all, queryKeys.people.all]) void queryClient.invalidateQueries({ queryKey });
  };

  const setRole = useMutation({
    mutationFn: (v: { id: string; role: string }) => api.patch(`/members/${v.id}`, { role: v.role }),
    onSuccess: refresh,
  });
  const revoke = useMutation({
    mutationFn: (v: { id: string; reason: string }) => api.post(`/members/${v.id}/revoke`, { reason: v.reason }),
    onSuccess: refresh,
  });
  const restore = useMutation({ mutationFn: (id: string) => api.post(`/members/${id}/restore`), onSuccess: refresh });
  const issue = useMutation({
    mutationFn: (m: Member) => api.post<{ token: string; expiresAt: string }>(`/members/${m.membershipId}/password-reset`),
    onSuccess: (r, m) =>
      // The token only exists here; it travels in the fragment, which is never sent to a server.
      setRecovery({ name: m.displayName, link: `${window.location.origin}/#recuperar=${r.token}`, expiresAt: r.expiresAt }),
  });
  const managed = (m: Member) => !m.isMe;

  return (
    <section style={{ marginTop: 'var(--space-6)' }} aria-labelledby="access-title">
      <h2 id="access-title">{t('accessSection.title')}</h2>
      <p className="small muted">{t('accessSection.intro')}</p>
      <ErrorAlert error={setRole.error ?? revoke.error ?? restore.error ?? issue.error} />
      {recovery && (
        <Alert tone="info">
          <p style={{ marginTop: 0 }}>
            <strong>{t('accessSection.recoveryCopyNow')}</strong>
            {t('accessSection.recoveryBody', {
              name: recovery.name,
              time: formatTime(recovery.expiresAt),
            })}
          </p>
          <input aria-label={t('accessSection.recoveryLinkLabel')} readOnly value={recovery.link} onFocus={(e) => e.target.select()} />
        </Alert>
      )}
      <QueryState query={members}>
        {(list) => (
          <section className="card">
            <DataTable<Member>
              caption={t('accessSection.caption')}
              rows={list}
              rowKey={(m) => m.membershipId}
              columns={[
                {
                  header: t('accessSection.person'),
                  cell: (m) => (
                    <>
                      <strong>{m.displayName}</strong> {m.isMe && <span className="badge badge--info">{t('accessSection.me')}</span>}
                      <div className="small muted">{m.email}</div>
                    </>
                  ),
                },
                {
                  header: t('accessSection.permission'),
                  cell: (m) =>
                    !managed(m) ? (
                      t('accessSection.administrator')
                    ) : !writable ? (
                      t(ROLE_LABEL_KEYS[m.readOnly ? 'VIEWER' : 'MEMBER'])
                    ) : (
                      <select
                        aria-label={t('accessSection.permissionOf', { name: m.displayName })}
                        value={m.readOnly ? 'VIEWER' : 'MEMBER'}
                        disabled={setRole.isPending || m.revokedAt !== null}
                        onChange={(e) => setRole.mutate({ id: m.membershipId, role: e.target.value })}
                      >
                        {Object.entries(ROLE_LABEL_KEYS).map(([value, key]) => (
                          <option key={value} value={value}>
                            {t(key)}
                          </option>
                        ))}
                      </select>
                    ),
                },
                {
                  header: t('accessSection.status'),
                  cell: (m) =>
                    m.revokedAt ? (
                      <span className="badge badge--warning">{t('accessSection.revokedBadge')}</span>
                    ) : (
                      <span className="badge badge--positive">{t('accessSection.active')}</span>
                    ),
                },
                {
                  header: t('accessSection.actions'),
                  cell: (m) =>
                    !managed(m) || !writable ? (
                      '—'
                    ) : m.revokedAt ? (
                      <Button
                        variant="secondary"
                        onClick={() => restore.mutate(m.membershipId)}
                        aria-label={t('accessSection.restoreOf', { name: m.displayName })}
                      >
                        {t('accessSection.restore')}
                      </Button>
                    ) : (
                      <div className="row">
                        <Button
                          variant="secondary"
                          onClick={() => setRecovering(m)}
                          aria-label={t('accessSection.recoverOf', { name: m.displayName })}
                        >
                          {t('accessSection.recover')}
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() => setRevoking(m)}
                          aria-label={t('accessSection.revokeOf', { name: m.displayName })}
                        >
                          {t('accessSection.revoke')}
                        </Button>
                      </div>
                    ),
                },
              ]}
            />
          </section>
        )}
      </QueryState>
      {revoking && (
        <ConfirmDialog
          title={t('accessSection.revokeTitle', { name: revoking.displayName })}
          confirmLabel={t('accessSection.revokeConfirm')}
          danger
          reasonLabel={t('accessSection.reason')}
          onCancel={() => setRevoking(null)}
          onConfirm={(reason) => {
            // The dialog closes only when the server accepts: a refused revoke keeps the reason written (WEB-12-17).
            const id = revoking.membershipId;
            revoke.mutate({ id, reason }, { onSuccess: () => setRevoking(null) });
          }}
        >
          <p>{t('accessSection.revokeBody')}</p>
        </ConfirmDialog>
      )}
      {recovering && (
        <ConfirmDialog
          title={t('accessSection.recoverTitle', { name: recovering.displayName })}
          confirmLabel={t('accessSection.recoverConfirm')}
          onCancel={() => setRecovering(null)}
          onConfirm={() => {
            const member = recovering;
            setRecovering(null);
            issue.mutate(member);
          }}
        >
          <p>{t('accessSection.recoverBody')}</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
