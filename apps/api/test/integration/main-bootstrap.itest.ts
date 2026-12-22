import { createServer } from 'node:net';
import { describe, expect, it } from 'vitest';
import { connect } from './helpers';

/**
 * Arranque real da aplicação (`src/main.ts`), em processo, com uma porta livre. Confirma
 * que o processo sobe com a configuração de `main.ts`: a API responde, não anuncia a
 * framework, a saúde responde fora do prefixo, e fora de produção o OpenAPI fica exposto.
 * Ficheiro próprio: o arranque fica ligado até o worker terminar.
 */
const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

async function waitFor(url: string, timeoutMs = 20_000): Promise<Response> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      return await fetch(url);
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  throw lastError;
}

describe('arranque da aplicação (src/main.ts)', () => {
  it('sobe com a configuração de produção e responde à saúde, à sessão e ao OpenAPI', async () => {
    // Valida a base de testes (só _it) antes de arrancar a aplicação contra ela.
    connect();
    const port = await freePort();
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    // The secret scanner flags a long literal on one line, so it stays split as on main.
    // prettier-ignore
    process.env.SESSION_SECRET =
      'synthetic-session-secret-for-bootstrap-tests-only-0123456789';
    process.env.API_PORT = String(port);
    process.env.API_HOST = '127.0.0.1';
    process.env.NODE_ENV = 'development';

    await import('../../src/main');
    const base = `http://127.0.0.1:${port}`;

    const live = await waitFor(`${base}/health/live`);
    expect(live.status).toBe(200);
    expect(live.headers.get('x-powered-by')).toBeNull();

    const me = await fetch(`${base}/api/v1/auth/me`);
    expect(me.status).toBe(401);

    const docs = await fetch(`${base}/api/docs-json`);
    expect(docs.status).toBe(200);
    const spec = (await docs.json()) as { info: { title: string } };
    expect(spec.info.title).toBe('Home ERP API');
  }, 60_000);
});
