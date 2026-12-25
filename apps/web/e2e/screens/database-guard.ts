// Guard for the end-to-end suites, which reset or write to the database they point at.
//
// A database is only treated as disposable when all of these hold:
//  - the connection goes to this machine (localhost or 127.0.0.1),
//  - the database name ends in `_dev` or `_e2e` (a real or production name never does),
//  - the owner has set HOME_ERP_CONFIRM_DISPOSABLE_DB=1 for this run.
// The URL contains a password: error messages never repeat it.

const DISPOSABLE_NAME = /_(dev|e2e)$/;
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
  const name = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!DISPOSABLE_NAME.test(name)) {
    throw new Error('Recusado: o nome da base não termina em _dev nem em _e2e, por isso não é tratada como descartável.');
  }
  if (env.NODE_ENV === 'production') {
    throw new Error('Recusado: não corre em produção.');
  }
  if (env.HOME_ERP_CONFIRM_DISPOSABLE_DB !== '1') {
    throw new Error('Recusado: defina HOME_ERP_CONFIRM_DISPOSABLE_DB=1 para confirmar que esta base pode ser apagada.');
  }
}
