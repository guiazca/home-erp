/**
 * Configuração validada no arranque.
 *
 * Uma variável em falta faz o processo falhar imediatamente, em vez de produzir
 * comportamento estranho a meio de um pedido. Fail-closed. Ver invariante I15.
 */

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  databaseUrl: string;
  sessionSecret: string;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  corsOrigins: string[];
  /** Duração absoluta da sessão. */
  sessionMaxAgeMs: number;
  /** Expiração por inatividade. */
  sessionIdleMs: number;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    throw new Error(
      `Variável de ambiente obrigatória em falta: ${name}. Copiar .env.example para .env.`,
    );
  }
  return value;
}

export function loadConfig(): AppConfig {
  const nodeEnv = (process.env.NODE_ENV ?? 'development') as AppConfig['nodeEnv'];
  const isProduction = nodeEnv === 'production';

  const sessionSecret = required('SESSION_SECRET');
  if (sessionSecret.length < 32) {
    throw new Error('SESSION_SECRET tem de ter pelo menos 32 caracteres.');
  }
  if (isProduction && sessionSecret.includes('CHANGE_ME')) {
    throw new Error('SESSION_SECRET de exemplo não pode ser usado em produção.');
  }

  return {
    nodeEnv,
    isProduction,
    port: Number(process.env.API_PORT ?? 3333),
    databaseUrl: required('DATABASE_URL'),
    sessionSecret,
    logLevel: (process.env.API_LOG_LEVEL ?? 'info') as AppConfig['logLevel'],
    corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:5173')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    sessionMaxAgeMs: 1000 * 60 * 60 * 24 * 30, // 30 dias
    sessionIdleMs: 1000 * 60 * 60 * 24 * 7, // 7 dias
  };
}
