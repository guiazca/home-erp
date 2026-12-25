import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { DocumentInboxService } from './document-inbox.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { TransactionsService } from '../transactions/transactions.service';

const H_A = '00000000-0000-4000-8000-00000000000a';
const USER = '00000000-0000-4000-8000-000000000011';

/** A refused QR carries a messageCode, not only a text (FIN-44). */
describe('DocumentInboxService.submitQr refusal (FIN-44)', () => {
  it('refuses an unreadable QR with a messageCode and its details', async () => {
    const service = new DocumentInboxService({} as unknown as PrismaService, {} as unknown as TransactionsService);
    const error = await service.submitQr(H_A, { userId: USER, actor: 'AI' as const }, 'lixo').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({ messageCode: 'QR_FISCAL_INVALID' });
  });
});
