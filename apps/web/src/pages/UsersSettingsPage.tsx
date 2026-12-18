import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type InstanceInfo, type Me } from '../lib/api';
import { canWrite } from '../lib/permissions';

/**
 * Configurações → Utilizadores. O cadastro público só pode ser alterado pelo
 * administrador da INSTÂNCIA (decidido pela API), não por qualquer proprietário
 * de um household.
 */
export function UsersSettingsPage({ me }: { me: Me }) {
  const writable = canWrite(me);
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useQuery<InstanceInfo>({
    queryKey: ['instance'],
    queryFn: () => api.get<InstanceInfo>('/instance'),
  });
  const toggle = useMutation({
    mutationFn: (open: boolean) => api.patch<InstanceInfo>('/instance/registration', { open }),
    onSuccess: (d) => {
      queryClient.setQueryData(['instance'], d);
      void queryClient.invalidateQueries({ queryKey: ['instance-public'] });
    },
  });
  const error = toggle.error instanceof ApiError ? toggle.error.problem : null;

  return (
    <>
      <div className="page-header">
        <h1>
          Configurações <span className="muted">›</span> Utilizadores
        </h1>
      </div>
      {isLoading ? (
        <div className="empty">A carregar…</div>
      ) : isError || !data ? (
        <div className="card empty">
          <p>Não foi possível carregar as definições.</p>
        </div>
      ) : (
        <div className="card stack">
          <div className="spread">
            <div>
              <h2 style={{ margin: 0 }}>Registo de novos utilizadores</h2>
              <p style={{ margin: 0 }}>
                Estado:{' '}
                <span className={`badge ${data.registrationOpen ? 'badge--warning' : 'badge--positive'}`}>
                  {data.registrationOpen ? 'Aberto' : 'Fechado'}
                </span>
              </p>
            </div>
            {data.isInstanceAdmin && writable && (
              <button
                className={data.registrationOpen ? undefined : 'secondary'}
                disabled={toggle.isPending}
                onClick={() => toggle.mutate(!data.registrationOpen)}
              >
                {data.registrationOpen ? 'Fechar o registo' : 'Abrir o registo'}
              </button>
            )}
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            {data.registrationOpen
              ? 'Qualquer pessoa que alcance esta aplicação (por exemplo, na rede local) pode criar uma conta e o seu próprio agregado. Recomendado: feche o registo depois de criar as contas da família.'
              : 'Ninguém consegue criar uma conta nova pela API nem pelo ecrã de entrada. Os utilizadores existentes continuam a entrar normalmente.'}
          </p>
          {!data.isInstanceAdmin && (
            <p className="small negative" style={{ margin: 0 }}>
              Só o administrador da instância (o primeiro utilizador) pode alterar isto.
            </p>
          )}
          {error && (
            <div className="alert alert--error" role="alert">
              {error.detail ?? error.title}
            </div>
          )}
          <p className="small muted" style={{ margin: 0 }}>
            O administrador da instância é distinto do papel de proprietário de um agregado: gere o que afeta toda a instalação
            (backups, registo e convites). Para acrescentar alguém à sua casa sem reabrir o registo a todos, crie um convite
            em «Família».
          </p>
        </div>
      )}
    </>
  );
}
