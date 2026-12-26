import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type AppInfo, type AppRegistry } from '../../lib/api';
import { Badge, Button, ConfirmDialog, ErrorAlert, QueryState } from '../../ui';

const TONE = { active: 'positive', disabled: 'warning', available: 'neutral' } as const;

/**
 * Módulos da instalação (ADR-0059). Todo o código vem com a versão; instalar e desativar
 * mudam só o que o servidor aceita. Quem pode fazê-lo é decidido pela API (`canManage`):
 * aqui os botões só deixam de aparecer.
 */
export function AppsPage() {
  const { t } = useTranslation('apps');
  const queryClient = useQueryClient();
  const registry = useQuery<AppRegistry>({ queryKey: ['apps'], queryFn: () => api.get<AppRegistry>('/apps') });
  const [confirming, setConfirming] = useState<AppInfo | null>(null);
  const change = useMutation({
    mutationFn: ({ key, action }: { key: string; action: 'install' | 'deactivate' }) => api.post<AppRegistry>(`/apps/${key}/${action}`, {}),
    // The shell reads the same list: the menu and what it asks of each application follow it.
    onSuccess: (data) => queryClient.setQueryData(['apps'], data),
  });
  // An application without a name in the catalog yet shows its key.
  const nameOf = (key: string) => t(`names.${key}`, { defaultValue: key });

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>
      <p className="muted">{t('intro')}</p>
      <QueryState query={registry}>
        {(data) => (
          <>
            {!data.canManage && <p className="small muted">{t('readOnly')}</p>}
            <ErrorAlert error={change.error} />
            <ul className="stack card-list">
              {data.apps.map((app) => (
                <li key={app.key} className="card">
                  <div className="spread">
                    <div>
                      <h2 className="flush">{nameOf(app.key)}</h2>
                      <p className="flush">
                        <Badge tone={TONE[app.status]}>{t(`status.${app.status}`)}</Badge>
                      </p>
                    </div>
                    {data.canManage &&
                      (app.status === 'active' ? (
                        <Button variant="secondary" disabled={change.isPending} onClick={() => setConfirming(app)}>
                          {t('deactivate')}
                        </Button>
                      ) : (
                        <Button
                          variant="primary"
                          disabled={change.isPending}
                          onClick={() => change.mutate({ key: app.key, action: 'install' })}
                        >
                          {app.status === 'available' ? t('install') : t('activate')}
                        </Button>
                      ))}
                  </div>
                  <p className="small muted flush">{t(`descriptions.${app.key}`, { defaultValue: '' })}</p>
                  {app.dependsOn.length > 0 && (
                    <p className="small muted flush">{t('dependsOn', { names: app.dependsOn.map(nameOf).join(', ') })}</p>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </QueryState>
      {confirming && (
        <ConfirmDialog
          title={t('deactivateTitle', { name: nameOf(confirming.key) })}
          confirmLabel={t('deactivate')}
          danger
          busy={change.isPending}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            // The dialog closes whatever the answer: a refusal is shown above the list.
            change.mutate({ key: confirming.key, action: 'deactivate' }, { onSettled: () => setConfirming(null) });
          }}
        >
          <p>{t('deactivateBody')}</p>
        </ConfirmDialog>
      )}
    </>
  );
}
