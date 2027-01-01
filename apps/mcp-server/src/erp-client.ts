/**
 * The only way this service reads household data: the existing REST API, with
 * the caller's own read-only credential forwarded as a bearer token (ADR-0034).
 * No database access, no business rules: the API decides what the token may see.
 */

export class ErpAccessError extends Error {
  constructor() {
    super('A API recusou a credencial (inválida, expirada ou revogada).');
  }
}

/** The API did not accept the token itself (401): expired, revoked or malformed. */
export class ErpUnauthorizedError extends ErpAccessError {}

/** The API refused the data sent (400): nothing was stored. The API's own text is not repeated. */
export class ErpRejectedError extends Error {
  constructor() {
    super('A API recusou os dados enviados (formato inválido). Nada foi guardado.');
  }
}

/** The API refused the request itself (400 on a read): the message is ours, never the API text. */
export class ErpBadRequestError extends Error {
  constructor(reason: string) {
    super(`Pedido inválido: ${reason}.`);
  }
}

export class ErpUnavailableError extends Error {
  constructor(
    reason: string,
    /** HTTP status of the answer; absent when there was none. */
    readonly status?: number,
  ) {
    super(`A API do Home ERP não respondeu como esperado (${reason}).`);
  }
}

export type Query = Record<string, string | number | undefined>;

export interface ErpClient {
  get(path: string, token: string, query?: Query): Promise<unknown>;
  /** Writes one resource. Only the tools marked `write` use it (ADR-0037, ADR-0056, ADR-0065). */
  post(path: string, token: string, body: unknown): Promise<unknown>;
}

const TIMEOUT_MS = 10_000;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

export function createErpClient(baseUrl: string, fetchImpl: typeof fetch = fetch): ErpClient {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    throw new Error('HOME_ERP_API_URL tem de ser um URL absoluto http ou https.');
  }
  if (base.protocol !== 'http:' && base.protocol !== 'https:') {
    throw new Error('HOME_ERP_API_URL tem de ser um URL absoluto http ou https.');
  }
  // The token travels in every request: plain http is allowed only to this machine.
  // config.ts applies the same rule at start-up; repeating it here protects every caller.
  const loopback = LOOPBACK_HOSTS.has(base.hostname.replace(/^\[|\]$/g, ''));
  if (base.protocol === 'http:' && !loopback) {
    throw new Error('HOME_ERP_API_URL em http só é aceite para loopback (127.0.0.1, localhost ou ::1); use https.');
  }
  const root = base.toString().replace(/\/$/, '');

  async function send(method: 'GET' | 'POST', path: string, token: string, init: { query?: Query; body?: unknown }): Promise<unknown> {
    const url = new URL(`${root}${path}`);
    for (const [key, value] of Object.entries(init.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    const headers: Record<string, string> = { authorization: `Bearer ${token}`, accept: 'application/json' };
    if (init.body !== undefined) headers['content-type'] = 'application/json';

    let response: Response;
    try {
      response = await fetchImpl(url, {
        method,
        headers,
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new ErpUnavailableError('ligação');
    }

    if (response.status === 401) throw new ErpUnauthorizedError();
    if (response.status === 403) throw new ErpAccessError();
    if (response.status === 400) {
      if (method === 'POST') throw new ErpRejectedError();
      throw new ErpBadRequestError('a API não aceitou os parâmetros');
    }
    if (!response.ok) throw new ErpUnavailableError(`estado ${response.status}`, response.status);

    try {
      return await response.json();
    } catch {
      throw new ErpUnavailableError('resposta sem JSON');
    }
  }

  return {
    get: (path, token, query = {}) => send('GET', path, token, { query }),
    post: (path, token, body) => send('POST', path, token, { body }),
  };
}
