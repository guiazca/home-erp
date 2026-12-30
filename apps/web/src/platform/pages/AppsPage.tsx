import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { api, type AppInfo, type AppRegistry } from '../../lib/api';
import { Badge, Button, ConfirmDialog, ErrorAlert, QueryState } from '../../ui';
import { AppSymbol } from './AppSymbol';
import { queryKeys } from '../../lib/query-keys';

const TONE = { active: 'positive', disabled: 'warning', available: 'neutral' } as const;

/**
 * Ecrã inicial: um quadrado por módulo em que a pessoa pode entrar (ADR-0060). Um clique entra
 * no módulo; dentro dele, o menu mostra só esse módulo. Todo o código vem com a versão; instalar
 * e desativar mudam só o que o servidor aceita, e quem pode fazê-lo é decidido pela API
 * (`canManage`): para os outros, a gestão nem aparece.
 */
export function AppsPage({ homes }: { homes: Readonly<Record<string, string>> }) {
  const { t } = useTranslation('apps');
  const queryClient = useQueryClient();
  const registry = useQuery<AppRegistry>({ queryKey: queryKeys.apps.all, queryFn: () => api.get<AppRegistry>('/apps') });
  const [confirming, setConfirming] = useState<AppInfo | null>(null);
  const change = useMutation({
    mutationFn: ({ key, action }: { key: string; action: 'install' | 'deactivate' }) => api.post<AppRegistry>(`/apps/${key}/${action}`, {}),
    // The shell reads the same list: the menu and what it asks of each application follow it.
    onSuccess: (data) => queryClient.setQueryData(queryKeys.apps.all, data),
  });
  // An application without a name in the catalog yet shows its key.
  const nameOf = (key: string) => t(`names.${key}`, { defaultValue: key });
  // The first screen of each application, from the shell that owns the menu registry.
  const homeOf = (key: string): string | undefined => homes[key];

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>
      <QueryState query={registry}>
        {(data) => {
          // A person enters an application that is active and has screens in this release.
          const tiles = data.apps.flatMap((app) => {
            const home = homeOf(app.key);
            return app.status === 'active' && home ? [{ key: app.key, home }] : [];
          });
          return (
            <>
              {tiles.length > 0 ? (
                <ul className="app-grid">
                  {tiles.map((tile) => (
                    <li key={tile.key}>
                      <Link className="app-tile" to={tile.home}>
                        <AppSymbol app={tile.key} />
                        <span>{nameOf(tile.key)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">{data.canManage ? t('noneForAdmin') : t('none')}</p>
              )}
              {data.canManage && (
                <details className="app-manage">
                  <summary>{t('manage')}</summary>
                  <p className="small muted">{t('intro')}</p>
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
                          {app.status === 'active' ? (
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
                          )}
                        </div>
                        <p className="small muted flush">{t(`descriptions.${app.key}`, { defaultValue: '' })}</p>
                        {app.status === 'active' && !homeOf(app.key) && <p className="small muted flush">{t('noScreens')}</p>}
                        {app.dependsOn.length > 0 && (
                          <p className="small muted flush">{t('dependsOn', { names: app.dependsOn.map(nameOf).join(', ') })}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          );
        }}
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
