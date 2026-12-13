/**
 * The only way this service reads household data: the existing REST API, with
 * the caller's own read-only credential forwarded as a bearer token (ADR-0031).
 * No database access, no business rules: the API decides what the token may see.
 */

export class ErpAccessError extends Error {
  constructor() {
    super('A API recusou a credencial (inválida, expirada ou revogada).');
  }
}

export class ErpUnavailableError extends Error {
  constructor(reason: string) {
    super(`A API do Home ERP não respondeu como esperado (${reason}).`);
  }
}

export type Query = Record<string, string | number | undefined>;

export interface ErpClient {
  get(path: string, token: string, query?: Query): Promise<unknown>;
}

const TIMEOUT_MS = 10_000;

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
  const root = base.toString().replace(/\/$/, '');

  return {
    async get(path, token, query = {}) {
      const url = new URL(`${root}${path}`);
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) url.searchParams.set(key, String(value));
      }

      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: 'GET',
          headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw new ErpUnavailableError('ligação');
      }

      if (response.status === 401 || response.status === 403) throw new ErpAccessError();
      if (!response.ok) throw new ErpUnavailableError(`estado ${response.status}`);

      try {
        return await response.json();
      } catch {
        throw new ErpUnavailableError('resposta sem JSON');
      }
    },
  };
}
