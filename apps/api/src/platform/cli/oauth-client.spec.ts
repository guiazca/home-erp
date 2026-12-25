import { describe, expect, it, vi } from 'vitest';
import { removeOAuthClient, runOAuthClientCommand } from './oauth-client';

describe('removeOAuthClient', () => {
  it('refuses an unknown client before opening a transaction', async () => {
    const prisma = {
      oAuthClient: { findUnique: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(),
    };
    await expect(removeOAuthClient(prisma as never, 'cliente-sintetico')).rejects.toThrow('Não há nenhum cliente OAuth');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('runOAuthClientCommand', () => {
  it('prints the usage and exits with 2 when the client id is missing', async () => {
    const out = vi.fn();
    const err = vi.fn();
    const code = await runOAuthClientCommand({} as never, ['remove'], { out, err });
    expect(code).toBe(2);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('remove <client_id>'));
  });
});
