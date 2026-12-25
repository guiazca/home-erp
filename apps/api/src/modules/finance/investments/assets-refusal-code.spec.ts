import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { AssetsService } from './assets.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const H_A = '00000000-0000-4000-8000-00000000000a';

/** A refused asset carries a messageCode, not only a text (FIN-44). */
describe('AssetsService.create refusal (FIN-44)', () => {
  it('refuses a broken asset with a messageCode and its details', async () => {
    const service = new AssetsService({} as unknown as PrismaService);
    // A listed class (ação) with no ticker breaks INVESTMENT_CODE_REQUIRED_LISTED.
    const error = await service.create(H_A, { assetClass: 'ACAO', name: 'Exemplo' } as never).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({ messageCode: 'INVESTMENT_ASSET_RULES_BROKEN' });
  });
});
