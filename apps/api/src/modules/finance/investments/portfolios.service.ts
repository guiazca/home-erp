import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import { assertPerson } from '../../../platform/people/assert-person';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditStamp } from '../../../platform/audit/audit-event';

const CURRENCY = 'BRL';

/**
 * Carteiras de investimento (incremento 1: só cadastro).
 *
 * Pertencem ao household e seguem as permissões existentes: todos os membros as
 * veem. O titular é descritivo (ADR-0018). Não tocam no ledger.
 * Todas as consultas filtram por `householdId`; um recurso de outro household
 * responde 404, nunca 403.
 */
@Injectable()
export class PortfoliosService {
  constructor(private readonly prisma: PrismaService) {}

  list(householdId: string, status?: 'ACTIVE' | 'ARCHIVED') {
    return this.prisma.investmentPortfolio.findMany({
      where: { householdId, ...(status ? { status } : {}) },
      include: { institution: { select: { id: true, name: true } } },
      orderBy: [{ status: 'asc' }, { name: 'asc' }],
    });
  }

  async findOne(householdId: string, id: string) {
    const portfolio = await this.prisma.investmentPortfolio.findFirst({
      where: { id, householdId },
      include: { institution: { select: { id: true, name: true } } },
    });
    if (!portfolio) throw new NotFoundException({ messageCode: 'PORTFOLIO_NOT_FOUND' });
    return portfolio;
  }

  async create(householdId: string, input: { name: string; institutionId?: string; holderPersonId?: string }, actorId?: string) {
    const name = this.cleanName(input.name);
    if (input.holderPersonId) await assertPerson(this.prisma, householdId, input.holderPersonId);
    if (input.institutionId) await this.assertInstitution(householdId, input.institutionId);

    const id = newId();
    try {
      return await this.prisma.$transaction(async (tx) => {
        const portfolio = await tx.investmentPortfolio.create({
          data: { id, householdId, name, institutionId: input.institutionId, holderPersonId: input.holderPersonId, currency: CURRENCY },
        });
        await this.audit(tx, householdId, 'investment.portfolio.created', id, ['name', 'institutionId', 'holderPersonId'], actorId);
        return portfolio;
      });
    } catch (e) {
      throw this.translate(e);
    }
  }

  async update(
    householdId: string,
    id: string,
    input: { name?: string; institutionId?: string | null; holderPersonId?: string | null },
    actorId?: string,
  ) {
    const current = await this.findOne(householdId, id);
    const data: Prisma.InvestmentPortfolioUncheckedUpdateInput = {};
    if (input.holderPersonId !== undefined) {
      if (input.holderPersonId) {
        await assertPerson(this.prisma, householdId, input.holderPersonId, current.holderPersonId);
      }
      data.holderPersonId = input.holderPersonId;
    }
    if (input.name !== undefined) data.name = this.cleanName(input.name);
    if (input.institutionId !== undefined) {
      if (input.institutionId) await this.assertInstitution(householdId, input.institutionId);
      data.institutionId = input.institutionId;
    }
    const changed = Object.keys(data);
    if (changed.length === 0) return this.findOne(householdId, id);

    try {
      await this.prisma.$transaction(async (tx) => {
        // updateMany com householdId no WHERE: nunca altera uma carteira alheia.
        const { count } = await tx.investmentPortfolio.updateMany({ where: { id, householdId }, data });
        if (count !== 1) throw new NotFoundException({ messageCode: 'PORTFOLIO_NOT_FOUND' });
        await this.audit(tx, householdId, 'investment.portfolio.updated', id, changed, actorId);
      });
    } catch (e) {
      throw this.translate(e);
    }
    return this.findOne(householdId, id);
  }

  archive(householdId: string, id: string, actorId?: string) {
    return this.changeStatus(householdId, id, 'ACTIVE', 'ARCHIVED', 'investment.portfolio.archived', actorId);
  }

  reactivate(householdId: string, id: string, actorId?: string) {
    return this.changeStatus(householdId, id, 'ARCHIVED', 'ACTIVE', 'investment.portfolio.reactivated', actorId);
  }

  private async changeStatus(
    householdId: string,
    id: string,
    from: 'ACTIVE' | 'ARCHIVED',
    to: 'ACTIVE' | 'ARCHIVED',
    action: string,
    actorId?: string,
  ) {
    const portfolio = await this.findOne(householdId, id);
    if (portfolio.status !== from) {
      throw new BadRequestException({
        messageCode: to === 'ARCHIVED' ? 'INVESTMENT_PORTFOLIO_NOT_ACTIVE_FOR_ARCHIVE' : 'INVESTMENT_PORTFOLIO_NOT_ARCHIVED_FOR_REACTIVATE',
      });
    }
    return this.prisma.$transaction(async (tx) => {
      // Condição no WHERE: dois pedidos simultâneos não duplicam a auditoria.
      const { count } = await tx.investmentPortfolio.updateMany({ where: { id, householdId, status: from }, data: { status: to } });
      if (count !== 1) throw new ConflictException({ messageCode: 'PORTFOLIO_CHANGED_CONCURRENTLY' });
      await this.audit(tx, householdId, action, id, ['status'], actorId);
      return { id, status: to };
    });
  }

  /** Instituições do household, para escolher na carteira (só leitura). */
  listInstitutions(householdId: string) {
    return this.prisma.institution.findMany({
      where: { householdId },
      select: { id: true, name: true, country: true },
      orderBy: { name: 'asc' },
    });
  }

  private cleanName(raw: string): string {
    const name = raw.trim();
    if (!name) throw new BadRequestException({ messageCode: 'INVESTMENT_NAME_EMPTY' });
    return name;
  }

  private async assertInstitution(householdId: string, institutionId: string) {
    const found = await this.prisma.institution.findFirst({ where: { id: institutionId, householdId }, select: { id: true } });
    if (!found) throw new NotFoundException({ messageCode: 'INVESTMENT_INSTITUTION_NOT_FOUND' });
  }

  private translate(e: unknown): unknown {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return new ConflictException({ messageCode: 'PORTFOLIO_NAME_TAKEN' });
    }
    return e;
  }

  private audit(
    tx: Prisma.TransactionClient,
    householdId: string,
    action: string,
    entityId: string,
    changedFields: string[],
    actorId?: string,
  ) {
    return tx.auditEvent.create({
      data: {
        ...auditStamp(),
        householdId,
        actorType: actorTypeOf(actorId),
        actorId,
        action,
        entityType: 'InvestmentPortfolio',
        entityId,
        changedFields,
      },
    });
  }
}
