import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service';
import { InstanceService } from './instance.service';

/** A new installation creates its settings row here: registration must start closed. */
describe('InstanceService.settings defaults', () => {
  it('creates a new installation with registration closed, not open to strangers', async () => {
    const upsert = vi.fn().mockResolvedValue({ registrationOpen: false, adminUserId: null, language: 'pt-PT' });
    const service = new InstanceService({ instanceSettings: { upsert } } as unknown as PrismaService);

    await service.settings();

    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ registrationOpen: false }) }));
  });
});
