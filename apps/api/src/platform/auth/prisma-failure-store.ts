import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { FailureRecord, FailureStore } from './failure-store';

/** Rows older than this no longer count for any limit. */
const RETENTION_MS = 10 * 60_000;

/**
 * Failed attempts in PostgreSQL. Instance data from before authentication, so it
 * belongs to no household. Only evaluated attempts are written (a refused one is
 * not), so what one address can add is bounded by its own limit.
 */
@Injectable()
export class PrismaFailureStore implements FailureStore {
  constructor(private readonly prisma: PrismaService) {}

  async add(record: FailureRecord): Promise<void> {
    await this.prisma.credentialFailure.deleteMany({
      where: { failedAt: { lte: new Date(record.failedAt.getTime() - RETENTION_MS) } },
    });
    await this.prisma.credentialFailure.create({ data: record });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.credentialFailure.deleteMany({ where: { id } });
  }

  async forgetAccount(accountKey: string): Promise<void> {
    await this.prisma.credentialFailure.updateMany({ where: { accountKey }, data: { accountKey: null } });
  }

  since(date: Date): Promise<FailureRecord[]> {
    return this.prisma.credentialFailure.findMany({ where: { failedAt: { gte: date } }, orderBy: { failedAt: 'asc' } });
  }
}
