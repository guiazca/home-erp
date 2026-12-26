// @vitest-environment jsdom
/**
 * CON-018: Network error handling (504, timeouts, non-JSON responses)
 * UI-003: Error messages in Portuguese
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { ApiError } from './api';

describe('API client error handling (CON-018, UI-003)', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...args: unknown[]) => Promise<unknown>>>;
  const originalFetch = global.fetch;

  beforeEach(() => {
    fetchMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.clearAllMocks();
  });

  describe('error responses with an empty body', () => {
    // Regression: `new ApiError(null, status)` threw a TypeError inside the request's own
    // catch, so the screen got «Ligação perdida» and the HTTP status was lost.
    it('keeps the HTTP status of a 500 with no body as an ApiError', async () => {
      fetchMock.mockResolvedValueOnce(new Response('', { status: 500 }));
      const { api, ApiError: Api, NetworkError } = await import('./api');

      const error = await api.get('/test').catch((e: unknown) => e);

      expect(error).toBeInstanceOf(Api);
      expect(error).not.toBeInstanceOf(NetworkError);
      expect((error as ApiError).status).toBe(500);
      expect((error as ApiError).problem.title).toBe('Erro no servidor');
    });

    it('keeps a 401 with no body as an ApiError and still signals the expired session', async () => {
      fetchMock.mockResolvedValueOnce(new Response('', { status: 401 }));
      const { api, ApiError: Api } = await import('./api');
      const signalled = vi.fn();
      window.addEventListener('home-erp:unauthorized', signalled);

      const error = await api.get('/test').catch((e: unknown) => e);

      window.removeEventListener('home-erp:unauthorized', signalled);
      expect(error).toBeInstanceOf(Api);
      expect((error as ApiError).status).toBe(401);
      expect(signalled).toHaveBeenCalledOnce();
    });

    it('a 503 object without a type does not break the maintenance check', async () => {
      fetchMock.mockResolvedValueOnce(new Response('{}', { status: 503 }));
      const { api, ApiError: Api } = await import('./api');
      const maintenance = vi.fn();
      window.addEventListener('home-erp:maintenance', maintenance);

      const error = await api.get('/test').catch((e: unknown) => e);

      window.removeEventListener('home-erp:maintenance', maintenance);
      expect(error).toBeInstanceOf(Api);
      expect((error as ApiError).status).toBe(503);
      expect(maintenance).not.toHaveBeenCalled();
    });

    it('turns a JSON body that is not a problem (null) into a status-based problem', async () => {
      fetchMock.mockResolvedValueOnce(new Response('null', { status: 502 }));
      const { api, ApiError: Api } = await import('./api');

      const error = await api.get('/test').catch((e: unknown) => e);

      expect(error).toBeInstanceOf(Api);
      expect((error as ApiError).status).toBe(502);
      expect((error as ApiError).problem.title).toBe('Gateway inválido');
    });
  });

  describe('maintenance signal (a restore is running)', () => {
    const MAINTENANCE = 'https://erp.example.test/problems/maintenance';
    const problem = (type: string, status: number) =>
      new Response(JSON.stringify({ type, title: 'Manutenção', status }), {
        status,
        headers: { 'content-type': 'application/problem+json' },
      });

    const signalsFor = async (response: Response) => {
      fetchMock.mockResolvedValueOnce(response);
      const { api } = await import('./api');
      const maintenance = vi.fn();
      window.addEventListener('home-erp:maintenance', maintenance);
      try {
        await api.get('/test').catch(() => undefined);
      } finally {
        window.removeEventListener('home-erp:maintenance', maintenance);
      }
      return maintenance.mock.calls.length;
    };

    it('signals it once for a 503 whose problem type ends in /maintenance', async () => {
      expect(await signalsFor(problem(MAINTENANCE, 503))).toBe(1);
    });

    it('does not signal it for a 500 that carries the same problem type', async () => {
      expect(await signalsFor(problem(MAINTENANCE, 500))).toBe(0);
    });

    it('does not signal it for a 503 of another kind', async () => {
      expect(await signalsFor(problem('https://erp.example.test/problems/overloaded', 503))).toBe(0);
    });
  });

  describe('network errors', () => {
    it('handles 504 gateway timeout as HTML (not JSON)', async () => {
      // 504 error from proxy is HTML, not JSON
      fetchMock.mockResolvedValueOnce({
        status: 504,
        ok: false,
        text: () => Promise.resolve('<html><body>Gateway Timeout</body></html>'),
      });

      const { api } = await import('./api');

      const error = await api.get('/test').catch((e: unknown) => e);

      // A parse failure (SyntaxError) must never escape: the status is kept in an ApiError.
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(504);
      expect((error as ApiError).problem.title).toBe('Servidor indisponível');
      expect((error as ApiError).problem.messageCode).toBe('NETWORK_UNAVAILABLE');
    });

    it('does not tell the user the network is down when a 404 answers without JSON', async () => {
      fetchMock.mockResolvedValueOnce({
        status: 404,
        ok: false,
        text: () => Promise.resolve('<html><body>Not Found</body></html>'),
      });

      const { api } = await import('./api');
      const { problemMessage } = await import('../ui/feedback/messages');

      const error = await api.get('/test').catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(404);
      expect(problemMessage(error)).toBe('Não foi possível concluir o pedido. Tente novamente.');
      expect(problemMessage(error)).not.toContain('rede');
    });

    it('keeps the original failure as the cause, and logs it, so a flaky test can say why (#179)', async () => {
      const original = new TypeError('Failed to fetch');
      fetchMock.mockRejectedValueOnce(original);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const { api, NetworkError } = await import('./api');
        const error = await api.get('/test').catch((e: unknown) => e);

        expect(error).toBeInstanceOf(NetworkError);
        expect((error as Error).message).toBe('Ligação perdida. Verifique a sua rede e tente novamente.');
        expect((error as Error).cause).toBe(original);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('TypeError: Failed to fetch'));
      } finally {
        warn.mockRestore();
      }
    });

    it('handles network timeout as NetworkError', async () => {
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      const { api, NetworkError } = await import('./api');

      await expect(api.get('/test')).rejects.toThrow(NetworkError);
    });

    it('handles 409 conflict exception (idempotency key mismatch)', async () => {
      fetchMock.mockResolvedValueOnce({
        status: 409,
        ok: false,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              type: 'https://example.com/errors/conflict',
              title: 'Conflict',
              status: 409,
              detail: 'Esta chave já foi usada com dados diferentes',
            }),
          ),
      });

      const { api } = await import('./api');

      try {
        await api.post('/finance/transactions/expense', {});
        expect.fail('Should have thrown ApiError');
      } catch (e) {
        expect(e).toBeInstanceOf(ApiError);
        expect((e as ApiError).status).toBe(409);
        expect((e as ApiError).problem.detail).toContain('chave');
      }
    });
  });

  describe('error extraction', () => {
    it('extracts Portuguese error messages from API response', async () => {
      fetchMock.mockResolvedValueOnce({
        status: 400,
        ok: false,
        text: () =>
          Promise.resolve(
            JSON.stringify({
              type: 'https://example.com/errors/validation',
              title: 'Validação',
              status: 400,
              detail: 'O valor não pode ser negativo',
            }),
          ),
      });

      const { api } = await import('./api');

      try {
        await api.post('/finance/transactions/expense', {});
        expect.fail('Should have thrown');
      } catch (e) {
        const error = e as ApiError;
        expect(error.message).toContain('negativo');
      }
    });
  });
});
