import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type InvestmentAssetClass } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import { normalizeCode, validateAssetFields, type AssetRuleIssue } from './asset-rules';
import { errorText } from '../../../shared/error-catalog';
import { actorTypeOf } from '../../../shared/audit-actor';
import { auditStamp } from '../../../platform/audit/audit-event';

const CURRENCY = 'BRL';

export interface CreateAssetInput {
  assetClass: InvestmentAssetClass;
  code?: string;
  name: string;
  issuer?: string;
  maturityDate?: string;
  indexer?: string;
  rateNote?: string;
}

/**
 * Cadastro de ativos brasileiros (incremento 1).
 *
 * Classe, código e moeda são imutáveis: são a identidade do ativo. O `indexer` e
 * o `rateNote` são texto descritivo — nada aqui calcula rendimento.
 */
@Injectable()
export class AssetsService {
  constructor(private readonly prisma: PrismaService) {}

  list(householdId: string, filters: { assetClass?: InvestmentAssetClass; status?: 'ACTIVE' | 'ARCHIVED'; q?: string } = {}) {
    const q = filters.q?.trim();
    return this.prisma.investmentAsset.findMany({
      where: {
        householdId,
        ...(filters.assetClass ? { assetClass: filters.assetClass } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { code: { contains: q, mode: 'insensitive' } }] } : {}),
      },
      orderBy: [{ status: 'asc' }, { assetClass: 'asc' }, { name: 'asc' }],
    });
  }

  async findOne(householdId: string, id: string) {
    const asset = await this.prisma.investmentAsset.findFirst({ where: { id, householdId } });
    if (!asset) throw new NotFoundException({ messageCode: 'ASSET_NOT_FOUND' });
    return asset;
  }

  async create(householdId: string, input: CreateAssetInput, actorId?: string) {
    const name = input.name.trim();
    if (!name) throw new BadRequestException({ messageCode: 'INVESTMENT_NAME_EMPTY' });
    const errors = validateAssetFields(input);
    if (errors.length > 0)
      throw new BadRequestException({ messageCode: 'INVESTMENT_ASSET_RULES_BROKEN', messageParams: { details: issueText(errors) } });

    const id = newId();
    try {
      return await this.prisma.$transaction(async (tx) => {
        const asset = await tx.investmentAsset.create({
          data: {
            id,
            householdId,
            assetClass: input.assetClass,
            code: normalizeCode(input.assetClass, input.code),
            name,
            currency: CURRENCY,
            issuer: input.issuer?.trim() || null,
            maturityDate: input.maturityDate ? new Date(input.maturityDate) : null,
            indexer: input.indexer?.trim() || null,
            rateNote: input.rateNote?.trim() || null,
          },
        });
        await this.audit(tx, householdId, 'investment.asset.created', id, ['assetClass', 'code', 'name'], actorId);
        return asset;
      });
    } catch (e) {
      throw this.translate(e);
    }
  }

  async update(
    householdId: string,
    id: string,
    input: { name?: string; issuer?: string | null; maturityDate?: string | null; indexer?: string | null; rateNote?: string | null },
    actorId?: string,
  ) {
    const existing = await this.findOne(householdId, id);

    const merged = {
      assetClass: existing.assetClass,
      code: existing.code,
      issuer: input.issuer !== undefined ? input.issuer : existing.issuer,
      maturityDate: input.maturityDate !== undefined ? input.maturityDate : existing.maturityDate?.toISOString().slice(0, 10),
      indexer: input.indexer !== undefined ? input.indexer : existing.indexer,
      rateNote: input.rateNote !== undefined ? input.rateNote : existing.rateNote,
    };
    const errors = validateAssetFields(merged);
    if (errors.length > 0)
      throw new BadRequestException({ messageCode: 'INVESTMENT_ASSET_RULES_BROKEN', messageParams: { details: issueText(errors) } });

    const data: Prisma.InvestmentAssetUncheckedUpdateInput = {};
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name) throw new BadRequestException({ messageCode: 'INVESTMENT_NAME_EMPTY' });
      data.name = name;
    }
    if (input.issuer !== undefined) data.issuer = input.issuer?.trim() || null;
    if (input.maturityDate !== undefined) data.maturityDate = input.maturityDate ? new Date(input.maturityDate) : null;
    if (input.indexer !== undefined) data.indexer = input.indexer?.trim() || null;
    if (input.rateNote !== undefined) data.rateNote = input.rateNote?.trim() || null;
    const changed = Object.keys(data);
    if (changed.length === 0) return existing;

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.investmentAsset.updateMany({ where: { id, householdId }, data });
      if (count !== 1) throw new NotFoundException({ messageCode: 'ASSET_NOT_FOUND' });
      await this.audit(tx, householdId, 'investment.asset.updated', id, changed, actorId);
    });
    return this.findOne(householdId, id);
  }

  archive(householdId: string, id: string, actorId?: string) {
    return this.changeStatus(householdId, id, 'ACTIVE', 'ARCHIVED', 'investment.asset.archived', actorId);
  }

  reactivate(householdId: string, id: string, actorId?: string) {
    return this.changeStatus(householdId, id, 'ARCHIVED', 'ACTIVE', 'investment.asset.reactivated', actorId);
  }

  private async changeStatus(
    householdId: string,
    id: string,
    from: 'ACTIVE' | 'ARCHIVED',
    to: 'ACTIVE' | 'ARCHIVED',
    action: string,
    actorId?: string,
  ) {
    const asset = await this.findOne(householdId, id);
    if (asset.status !== from) {
      throw new BadRequestException({
        messageCode: to === 'ARCHIVED' ? 'INVESTMENT_ASSET_NOT_ACTIVE_FOR_ARCHIVE' : 'INVESTMENT_ASSET_NOT_ARCHIVED_FOR_REACTIVATE',
      });
    }
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.investmentAsset.updateMany({ where: { id, householdId, status: from }, data: { status: to } });
      if (count !== 1) throw new ConflictException({ messageCode: 'ASSET_CHANGED_CONCURRENTLY' });
      await this.audit(tx, householdId, action, id, ['status'], actorId);
      return { id, status: to };
    });
  }

  private translate(e: unknown): unknown {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return new ConflictException({ messageCode: 'ASSET_CODE_TAKEN' });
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
        entityType: 'InvestmentAsset',
        entityId,
        changedFields,
      },
    });
  }
}

/** The rule texts of a refusal, joined as the screen shows them. */
function issueText(issues: AssetRuleIssue[]): string {
  return issues.map((issue) => errorText(issue.code, issue.params) ?? issue.code).join(' ');
}
