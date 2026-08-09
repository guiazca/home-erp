import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { IsArray, IsISO8601, IsUUID, Matches, ValidateNested, IsOptional } from 'class-validator';
import { Type } from 'class-transformer';
import { BudgetsService } from './budgets.service';
import { HouseholdId } from '../auth/session.guard';

export class BudgetLineDto {
  @IsUUID() categoryId!: string;
  @Matches(/^\d+(\.\d{1,6})?$/, { message: 'plannedAmount tem de ser um decimal em string' })
  plannedAmount!: string;
}

export class UpsertBudgetDto {
  /** Qualquer dia do mês orçamentado. */
  @IsISO8601() month!: string;
  @Matches(/^[A-Za-z]{3}$/) currency!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BudgetLineDto)
  lines!: BudgetLineDto[];
}

export class BudgetStatusQuery {
  /** Qualquer dia do mês pretendido. Omitido assume o mês corrente. */
  @IsOptional() @IsISO8601() month?: string;
}

@Controller('budgets')
export class BudgetsController {
  constructor(private readonly budgets: BudgetsService) {}

  @Get()
  list(@HouseholdId() householdId: string) {
    return this.budgets.listPeriods(householdId);
  }

  @Get('status')
  status(@HouseholdId() householdId: string, @Query() query: BudgetStatusQuery) {
    return this.budgets.status(householdId, query.month ? new Date(query.month) : new Date());
  }

  @Post()
  upsert(@HouseholdId() householdId: string, @Body() dto: UpsertBudgetDto) {
    return this.budgets.upsert(householdId, {
      month: new Date(dto.month),
      currency: dto.currency,
      lines: dto.lines,
    });
  }
}
