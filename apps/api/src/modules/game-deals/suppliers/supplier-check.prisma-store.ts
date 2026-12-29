import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { SupplierCheck, SupplierCheckStore } from '../domain/supplier-check';

export function createPrismaSupplierCheckStore(prisma: Pick<PrismaService, 'supplierCheck'>): SupplierCheckStore {
  return {
    async find(supplier) {
      // The database only accepts the known failures (check constraint).
      return (await prisma.supplierCheck.findUnique({ where: { supplier } })) as SupplierCheck | null;
    },

    async record(supplier, at, failure) {
      const seen = { lastAttemptAt: at, lastFailure: failure, ...(failure === null && { lastSuccessAt: at }) };
      await prisma.supplierCheck.upsert({ where: { supplier }, create: { supplier, ...seen }, update: seen });
    },
  };
}
