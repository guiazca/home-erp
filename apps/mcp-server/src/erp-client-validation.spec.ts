import { describe, expect, it } from 'vitest';
import { createErpClient, ErpBadRequestError, ErpRejectedError } from './erp-client';

const reply = (status: number) => () =>
  Promise.resolve(new Response('{"message":"interno"}', { status, headers: { 'content-type': 'application/json' } }));

describe('erp-client: um 400 não se confunde com «API indisponível»', () => {
  it('num GET, um 400 é um pedido inválido (sem mensagem da API)', async () => {
    const client = createErpClient('https://api.exemplo.pt/api/v1', reply(400));
    const err = await client.get('/finance/calendar', 't').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ErpBadRequestError);
    expect((err as Error).message).not.toContain('interno');
  });

  it('num POST, um 400 continua a ser «dados recusados» (nada foi guardado)', async () => {
    const client = createErpClient('https://api.exemplo.pt/api/v1', reply(400));
    await expect(client.post('/finance/documents/inbox/qr', 't', {})).rejects.toBeInstanceOf(ErpRejectedError);
  });
});
