import type { PrismaClient } from '@prisma/client';

/**
 * Replays SQL text from an old migration file. Prisma sets the session's search_path
 * from the datasource schema, so schema-qualified tables are only found when the
 * transaction sets its own search path (SET LOCAL, scoped to this transaction).
 */
export async function replayMigrationSql(prisma: PrismaClient, sql: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET LOCAL search_path TO finance, core, public');
    await tx.$executeRawUnsafe(sql);
  });
}
