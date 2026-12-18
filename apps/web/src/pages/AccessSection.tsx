import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Alert, Button, ConfirmDialog, DataTable, ErrorAlert, QueryState } from '../ui';

export interface Member {
  membershipId: string;
  displayName: string;
  email: string;
  role: string;
  readOnly: boolean;
  revokedAt: string | null;
  isMe: boolean;
}

export const ROLE_LABELS = { MEMBER: 'Acesso total', VIEWER: 'Só leitura' } as const;

/**
 * Who can get in (instance administrator only; the server enforces it). Changing
 * a level or withdrawing access applies to the person's next request.
 */
export function AccessSection({ writable }: { writable: boolean }) {
  const queryClient = useQueryClient();
  const members = useQuery<Member[]>({ queryKey: ['access-members'], queryFn: () => api.get<Member[]>('/members') });
  const [revoking, setRevoking] = useState<Member | null>(null);
  const [recovering, setRecovering] = useState<Member | null>(null);
  const [recovery, setRecovery] = useState<{ name: string; link: string; expiresAt: string } | null>(null);
  const refresh = () => {
    for (const key of ['access-members', 'people', 'members']) void queryClient.invalidateQueries({ queryKey: [key] });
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
      <h2 id="access-title">Acessos</h2>
      <p className="small muted">
        «Só leitura» vê os dados do agregado e não os altera. Retirar o acesso termina as sessões; a pessoa e tudo o que
        registou mantêm-se.
      </p>
      <ErrorAlert error={setRole.error ?? revoke.error ?? restore.error ?? issue.error} />
      {recovery && (
        <Alert tone="info">
          <p style={{ marginTop: 0 }}>
            <strong>Copie agora:</strong> a ligação de recuperação de {recovery.name} não volta a ser mostrada. Serve uma
            vez e expira às {new Date(recovery.expiresAt).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}.
            Quem a tiver pode definir a palavra-passe dessa conta.
          </p>
          <input aria-label="Ligação de recuperação" readOnly value={recovery.link} onFocus={(e) => e.target.select()} />
        </Alert>
      )}
      <QueryState query={members}>
        {(list) => (
          <section className="card">
            <DataTable<Member>
              caption="Pessoas com acesso, atual ou retirado"
              rows={list}
              rowKey={(m) => m.membershipId}
              columns={[
                {
                  header: 'Pessoa',
                  cell: (m) => (
                    <>
                      <strong>{m.displayName}</strong> {m.isMe && <span className="badge badge--info">Eu</span>}
                      <div className="small muted">{m.email}</div>
                    </>
                  ),
                },
                {
                  header: 'Permissão',
                  cell: (m) =>
                    !managed(m) ? (
                      'Acesso total (administrador)'
                    ) : !writable ? (
                      ROLE_LABELS[m.readOnly ? 'VIEWER' : 'MEMBER']
                    ) : (
                      <select
                        aria-label={`Permissão de ${m.displayName}`}
                        value={m.readOnly ? 'VIEWER' : 'MEMBER'}
                        disabled={setRole.isPending || m.revokedAt !== null}
                        onChange={(e) => setRole.mutate({ id: m.membershipId, role: e.target.value })}
                      >
                        {Object.entries(ROLE_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    ),
                },
                {
                  header: 'Estado',
                  cell: (m) =>
                    m.revokedAt ? <span className="badge badge--warning">Acesso retirado</span> : <span className="badge badge--positive">Ativo</span>,
                },
                {
                  header: 'Ações',
                  cell: (m) =>
                    !managed(m) || !writable ? (
                      '—'
                    ) : m.revokedAt ? (
                      <Button variant="secondary" onClick={() => restore.mutate(m.membershipId)} aria-label={`Restaurar o acesso de ${m.displayName}`}>
                        Restaurar acesso
                      </Button>
                    ) : (
                      <div className="row">
                        <Button variant="secondary" onClick={() => setRecovering(m)} aria-label={`Recuperar a palavra-passe de ${m.displayName}`}>
                          Recuperar palavra-passe
                        </Button>
                        <Button variant="secondary" onClick={() => setRevoking(m)} aria-label={`Retirar o acesso de ${m.displayName}`}>
                          Retirar acesso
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
          title={`Retirar o acesso de ${revoking.displayName}?`}
          confirmLabel="Retirar acesso"
          danger
          reasonLabel="Motivo"
          onCancel={() => setRevoking(null)}
          onConfirm={(reason) => {
            const id = revoking.membershipId;
            setRevoking(null);
            revoke.mutate({ id, reason });
          }}
        >
          <p>As sessões terminam já. A pessoa e o histórico mantêm-se, e o acesso pode ser restaurado.</p>
        </ConfirmDialog>
      )}
      {recovering && (
        <ConfirmDialog
          title={`Criar uma ligação de recuperação para ${recovering.displayName}?`}
          confirmLabel="Criar ligação"
          onCancel={() => setRecovering(null)}
          onConfirm={() => {
            const member = recovering;
            setRecovering(null);
            issue.mutate(member);
          }}
        >
          <p>
            Entregue-a só à própria pessoa. Ao ser usada, define uma palavra-passe nova e termina todas as sessões dela.
            Fica registado que a criou.
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}
