import { householdToday } from '../shared/household-today';
import { Body, Controller, Get, Injectable, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { IsEnum, IsOptional, IsString, Length } from 'class-validator';
import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RecurringService } from '../recurring/recurring.service';
import { ContractAuditService } from '../contracts/contract-audit.service';
import { Auth, HouseholdId } from '../auth/session.guard';
import type { AuthenticatedContext } from '../auth/auth.service';
import { formatIso } from '../shared/dates';
import { newId } from '../shared/id';
import { toMoneyString } from '../shared/money';
import { IsCivilDate } from '../shared/validation';

/**
 * Financial Inbox.
 *
 * O elemento central da experiência: o utilizador não procura problemas
 * espalhados pelo sistema — o sistema traz os problemas até ele.
 *
 * Regra vinculativa: um alerta sem causa provável e sem evidência NÃO é
 * entregue. A fadiga de alertas mata este produto; ver secção 17 do estudo.
 */
@Injectable()
export class InboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recurring: RecurringService,
    private readonly contractAudit?: ContractAuditService,
  ) {}

  async list(householdId: string, status: 'OPEN' | 'RESOLVED' | 'ALL' = 'OPEN') {
    const today = await householdToday(this.prisma, householdId);

    const items = await this.prisma.reviewItem.findMany({
      where: {
        householdId,
        ...(status === 'ALL'
          ? {}
          : status === 'OPEN'
            ? {
                OR: [
                  { status: 'OPEN' },
                  // Adiados voltam a aparecer quando o prazo passa.
                  { status: 'SNOOZED', snoozedUntil: { lte: today } },
                ],
              }
            : { status: 'RESOLVED' }),
      },
      include: { discrepancy: true },
      orderBy: [{ severity: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });

    return items.map((item) => ({
      id: item.id,
      kind: item.kind,
      severity: item.severity,
      title: item.title,
      description: item.description,
      financialImpact: item.financialImpact
        ? toMoneyString(item.financialImpact.toString())
        : null,
      currency: item.currency,
      status: item.status,
      snoozedUntil: item.snoozedUntil ? formatIso(item.snoozedUntil) : null,
      createdAt: item.createdAt.toISOString(),
      subject: item.subjectType ? { type: item.subjectType, id: item.subjectId } : null,
      // A evidência é obrigatória para o item poder ser accionado.
      evidence: item.discrepancy
        ? {
            explanation: item.discrepancy.explanation,
            detectedByRule: item.discrepancy.detectedByRule,
            ruleVersion: item.discrepancy.ruleVersion,
            expectedAmount: item.discrepancy.expectedAmount?.toString() ?? null,
            actualAmount: item.discrepancy.actualAmount?.toString() ?? null,
            deltaAmount: item.discrepancy.deltaAmount?.toString() ?? null,
            deltaPercent: item.discrepancy.deltaPercent?.toString() ?? null,
            detail: item.discrepancy.evidence,
          }
        : null,
    }));
  }

  async counts(householdId: string) {
    const today = await householdToday(this.prisma, householdId);
    const [open, high] = await Promise.all([
      this.prisma.reviewItem.count({
        where: {
          householdId,
          OR: [{ status: 'OPEN' }, { status: 'SNOOZED', snoozedUntil: { lte: today } }],
        },
      }),
      this.prisma.reviewItem.count({
        where: { householdId, status: 'OPEN', severity: 'HIGH' },
      }),
    ]);
    return { open, high };
  }

  async resolve(
    householdId: string,
    id: string,
    action: 'RESOLVED' | 'DISMISSED',
    resolution: string | undefined,
    actorId: string,
  ) {
    const item = await this.prisma.reviewItem.findFirst({ where: { id, householdId } });
    if (!item) throw new NotFoundException('Item não encontrado.');

    return this.prisma.reviewItem.update({
      where: { id },
      data: {
        status: action,
        resolvedAt: new Date(),
        resolvedBy: actorId,
        resolution,
      },
    });
  }

  async snooze(householdId: string, id: string, until: Date) {
    const item = await this.prisma.reviewItem.findFirst({ where: { id, householdId } });
    if (!item) throw new NotFoundException('Item não encontrado.');

    return this.prisma.reviewItem.update({
      where: { id },
      data: { status: 'SNOOZED', snoozedUntil: until },
    });
  }

  /**
   * Corre as verificações determinísticas e alimenta a fila.
   *
   * Sem IA. Regras identificadas e versionadas, resultado reproduzível.
   */
  async runChecks(
    householdId: string,
  ): Promise<{ missingCharges: number; uncategorized: number; contractDivergences: number }> {
    const missingCharges = await this.recurring.detectMissingCharges(householdId);
    const contractDivergences = this.contractAudit ? (await this.contractAudit.sweep(householdId)).created : 0;

    // Transações sem categoria precisam de intervenção humana.
    const uncategorizedTx = await this.prisma.transaction.findMany({
      where: {
        householdId,
        status: { not: 'CANCELLED' },
        kind: { in: ['EXPENSE', 'INCOME'] },
        postings: { none: { categoryId: { not: null } } },
      },
      select: { id: true, description: true, date: true },
      take: 50,
    });

    let uncategorized = 0;
    for (const tx of uncategorizedTx) {
      const existing = await this.prisma.reviewItem.findFirst({
        where: {
          householdId,
          kind: 'UNCATEGORIZED',
          subjectId: tx.id,
          status: { in: ['OPEN', 'SNOOZED'] },
        },
        select: { id: true },
      });
      if (existing) continue;

      await this.prisma.reviewItem.create({
        data: {
          id: newId(),
          householdId,
          kind: 'UNCATEGORIZED',
          severity: 'LOW',
          title: `Por categorizar: ${tx.description}`,
          description: `Transação de ${formatIso(tx.date)} sem categoria.`,
          subjectType: 'Transaction',
          subjectId: tx.id,
        },
      });
      uncategorized += 1;
    }

    return { missingCharges, uncategorized, contractDivergences };
  }
}

export class ResolveDto {
  @IsEnum(['RESOLVED', 'DISMISSED'] as const) action!: 'RESOLVED' | 'DISMISSED';
  @IsOptional() @IsString() @Length(0, 500) resolution?: string;
}

export class SnoozeDto {
  @IsCivilDate() until!: string;
}

@Controller('inbox')
export class InboxController {
  constructor(private readonly inbox: InboxService) {}

  @Get()
  list(
    @HouseholdId() householdId: string,
    @Query('status') status?: 'OPEN' | 'RESOLVED' | 'ALL',
  ) {
    return this.inbox.list(householdId, status ?? 'OPEN');
  }

  @Get('counts')
  counts(@HouseholdId() householdId: string) {
    return this.inbox.counts(householdId);
  }

  @Post('run-checks')
  runChecks(@HouseholdId() householdId: string) {
    return this.inbox.runChecks(householdId);
  }

  @Patch(':id/resolve')
  resolve(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveDto,
  ) {
    return this.inbox.resolve(householdId, id, dto.action, dto.resolution, auth.userId);
  }

  @Patch(':id/snooze')
  snooze(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SnoozeDto,
  ) {
    return this.inbox.snooze(householdId, id, new Date(dto.until));
  }
}
