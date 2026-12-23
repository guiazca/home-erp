import { Body, Controller, Delete, Get, Put, Query } from '@nestjs/common';
import { IsOptional, IsUUID, Matches } from 'class-validator';
import { BudgetsService } from './budgets.service';
import { ApiReadOnlyAllowed, Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';
import { IsCivilMonthOrDate, IsCurrencyCode } from '../../../shared/validation';
import { UUID_RE } from '../../../shared/id';

export class SetLimitDto {
  /** Qualquer dia do mês orçamentado. */
  @IsCivilMonthOrDate() month!: string;
  @IsUUID() categoryId!: string;
  @IsCurrencyCode() currency!: string;
  @Matches(/^\d{1,14}(\.\d{1,6})?$/, { message: 'VALIDATION_PLANNED_AMOUNT_NOT_DECIMAL' })
  plannedAmount!: string;
}

export class RemoveLimitQuery {
  @IsCivilMonthOrDate() month!: string;
  @IsUUID() categoryId!: string;
  @Matches(/^[A-Za-z]{3}$/) currency!: string;
}

export class BudgetStatusQuery {
  /** Qualquer dia do mês pretendido. Omitido assume o mês corrente. */
  @IsOptional() @IsCivilMonthOrDate() month?: string;
}

@Controller('finance/budgets')
export class BudgetsController {
  constructor(private readonly budgets: BudgetsService) {}

  @Get()
  list(@HouseholdId() householdId: string, @Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    // A malformed cursor yields an empty page, as elsewhere; it never reaches the database.
    if (cursor && !UUID_RE.test(cursor)) return { items: [], nextCursor: null };
    const parsedLimit = Number(limit);
    return this.budgets.listPeriods(householdId, {
      cursor: cursor || undefined,
      limit: Number.isInteger(parsedLimit) && parsedLimit >= 1 ? parsedLimit : undefined,
    });
  }

  @ApiReadOnlyAllowed()
  @Get('status')
  async status(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() query: BudgetStatusQuery) {
    const month = query.month ? new Date(query.month) : await this.budgets.today(householdId);
    return this.budgets.status(householdId, month, auth);
  }

  /** Cria ou edita o limite de uma categoria num mês e moeda. */
  @Put('limits')
  setLimit(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: SetLimitDto) {
    return this.budgets.setLimit(householdId, { ...dto, month: new Date(dto.month) }, auth.userId);
  }

  @Delete('limits')
  removeLimit(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() query: RemoveLimitQuery) {
    return this.budgets.removeLimit(householdId, { ...query, month: new Date(query.month) }, auth.userId);
  }
}
