/**
 * Configuração validada no arranque.
 *
 * Uma variável em falta faz o processo falhar imediatamente, em vez de produzir
 * comportamento estranho a meio de um pedido. Fail-closed. Ver invariante I15.
 */
import { DEFAULT_LOCALE, isSupportedLocale, textOrCodeIn } from '../../shared/error-catalog';

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProduction: boolean;
  /**
   * Idioma dos textos de arranque (antes de a base de dados ser lida). Não é o idioma da
   * instalação, que vive na base de dados (ADR-0048). Mudar exige reinício.
   */
  appLocale: string;
  port: number;
  /** Interface de escuta. Omissão: loopback; em contentor, 0.0.0.0 (a rede Docker isola a API). */
  host: string;
  /** Cookie de sessão só por HTTPS. Omissão: igual a isProduction; false para HTTP na LAN. */
  cookieSecure: boolean;
  /** Valor de `trust proxy` do Express (nomes, CIDRs ou lista separada por vírgulas). */
  trustProxy: string;
  databaseUrl: string;
  sessionSecret: string;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  corsOrigins: string[];
  /** Duração absoluta da sessão. */
  sessionMaxAgeMs: number;
  /** Expiração por inatividade. */
  sessionIdleMs: number;
  /**
   * Origem pública do servidor de autorização (ADR-0051), ex.: https://api.exemplo.org.
   * Sem ela, os endpoints OAuth não existem. Só https, ou http para loopback.
   */
  oauthIssuerUrl?: string;
  /** URL canónico do MCP remoto, que os clientes enviam como `resource`. Ex.: https://mcp.exemplo.org/mcp. */
  oauthResourceUrl?: string;
  /** Origem da web, para a página de consentimento. */
  publicWebUrl: string;
}

/** Origem sem caminho, query nem fragmento. Https, ou http só para loopback. */
function publicOriginOrThrow(name: string, raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${name} must be an absolute URL.`);
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const schemeOk = url.protocol === 'https:' || (url.protocol === 'http:' && loopback);
  if (!schemeOk || url.search || url.hash || url.username || url.password) {
    throw new Error(`${name} must be https (or http for loopback), without credentials, query or fragment.`);
  }
  return url.origin;
}

/** OAuth para clientes de IA (ADR-0051). Ativo só quando o emissor e o recurso estão definidos. */
function oauthSettings(): { oauthIssuerUrl?: string; oauthResourceUrl?: string } {
  const issuer = process.env.OAUTH_ISSUER_URL?.trim();
  const resource = process.env.OAUTH_RESOURCE_URL?.trim();
  if (!issuer && !resource) return {};
  if (!issuer || !resource) {
    throw new Error('OAUTH_ISSUER_URL and OAUTH_RESOURCE_URL must be set together.');
  }
  const resourceUrl = new URL(resource);
  if (resourceUrl.pathname !== '/mcp') throw new Error('OAUTH_RESOURCE_URL must end with /mcp.');
  return {
    oauthIssuerUrl: publicOriginOrThrow('OAUTH_ISSUER_URL', issuer),
    oauthResourceUrl: `${publicOriginOrThrow('OAUTH_RESOURCE_URL', resource)}/mcp`,
  };
}

function required(name: string, locale: string): string {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    throw new Error(textOrCodeIn(locale, 'ENV_REQUIRED_MISSING', { name }));
  }
  return value;
}

const NODE_ENVS: ReadonlyArray<AppConfig['nodeEnv']> = ['development', 'test', 'production'];

export function loadConfig(): AppConfig {
  // Os textos de arranque usam APP_LOCALE quando é válido; sem ele, pt-PT. Inválido: falha no arranque.
  const requestedLocale = process.env.APP_LOCALE?.trim() || DEFAULT_LOCALE;
  if (!isSupportedLocale(requestedLocale)) {
    throw new Error(textOrCodeIn(DEFAULT_LOCALE, 'ENV_APP_LOCALE_UNSUPPORTED', { value: requestedLocale }));
  }
  const appLocale = requestedLocale;

  // Anything but "production" exposes error details and the API docs, so a missing or misspelt
  // value must not fall back to development (FIN-026, invariant I15).
  const nodeEnv = process.env.NODE_ENV as AppConfig['nodeEnv'];
  if (!NODE_ENVS.includes(nodeEnv)) {
    throw new Error(textOrCodeIn(appLocale, 'ENV_NODE_ENV_INVALID', { value: nodeEnv ?? '' }));
  }
  const isProduction = nodeEnv === 'production';

  const sessionSecret = required('SESSION_SECRET', appLocale);
  if (sessionSecret.length < 32) {
    throw new Error(textOrCodeIn(appLocale, 'ENV_SESSION_SECRET_TOO_SHORT'));
  }
  if (isProduction && sessionSecret.includes('CHANGE_ME')) {
    throw new Error(textOrCodeIn(appLocale, 'ENV_SESSION_SECRET_EXAMPLE'));
  }

  // Token do endpoint de versão (opcional). Se existir, tem de ser forte.
  const systemInfoToken = process.env.SYSTEM_INFO_TOKEN?.trim();
  if (systemInfoToken && systemInfoToken.length < 32) {
    throw new Error(textOrCodeIn(appLocale, 'ENV_SYSTEM_INFO_TOKEN_TOO_SHORT'));
  }

  return {
    nodeEnv,
    isProduction,
    appLocale,
    port: Number(process.env.API_PORT ?? 3333),
    host: process.env.API_HOST?.trim() || '127.0.0.1',
    cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE.trim().toLowerCase() === 'true' : isProduction,
    trustProxy: process.env.TRUST_PROXY?.trim() || 'loopback',
    databaseUrl: required('DATABASE_URL', appLocale),
    sessionSecret,
    logLevel: (process.env.API_LOG_LEVEL ?? 'info') as AppConfig['logLevel'],
    corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:5173')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    sessionMaxAgeMs: 1000 * 60 * 60 * 24 * 30, // 30 dias
    sessionIdleMs: 1000 * 60 * 60 * 24 * 7, // 7 dias
    ...oauthSettings(),
    publicWebUrl: publicOriginOrThrow('PUBLIC_WEB_URL', process.env.PUBLIC_WEB_URL?.trim() || 'http://localhost:5173'),
  };
}
