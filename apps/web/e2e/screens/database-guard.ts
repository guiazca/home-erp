// Guard for the end-to-end suites, which reset or write to the database they point at.
//
// A database is only treated as disposable when both of these hold:
//  - the connection goes to this machine (localhost or 127.0.0.1),
//  - the owner has set HOME_ERP_CONFIRM_DISPOSABLE_DB=1 for this run.
// The owner confirmed that everything on this machine is development and that production
// is elsewhere, with no access from here, so the database name is no longer checked.
// The URL contains a password: error messages never repeat it.

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

export function assertDisposableDatabase(databaseUrl: string, env: Record<string, string | undefined>): void {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error('Recusado: DATABASE_URL inválido.');
  }
  if (!LOCAL_HOSTS.has(url.hostname)) {
    throw new Error('Recusado: a base de testes tem de estar nesta máquina (localhost ou 127.0.0.1).');
  }
  if (env.NODE_ENV === 'production') {
    throw new Error('Recusado: não corre em produção.');
  }
  if (env.HOME_ERP_CONFIRM_DISPOSABLE_DB !== '1') {
    throw new Error('Recusado: defina HOME_ERP_CONFIRM_DISPOSABLE_DB=1 para confirmar que esta base pode ser apagada.');
  }
}
