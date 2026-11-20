import { Controller, Get, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsISO8601, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { ReportsService } from './reports.service';
import { HouseholdId } from '../auth/session.guard';

export class MonthlyReportQuery {
  /** Any day of the wanted month. Defaults to the current month. */
  @IsOptional() @IsISO8601() month?: string;
  /** View filter: only movements of accounts owned by this membership. Never restricts access. */
  @IsOptional() @IsUUID() ownerMembershipId?: string;
}

export class AnnualReportQuery {
  /** Wanted year. Defaults to the current year. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(2000) @Max(2100) year?: number;
}

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('monthly')
  monthly(@HouseholdId() householdId: string, @Query() query: MonthlyReportQuery) {
    return this.reports.monthly(householdId, query.month ? new Date(query.month) : new Date(), query.ownerMembershipId);
  }

  @Get('balances')
  balances(@HouseholdId() householdId: string, @Query() query: MonthlyReportQuery) {
    return this.reports.balances(householdId, query.month ? new Date(query.month) : new Date(), query.ownerMembershipId);
  }

  @Get('annual')
  annual(@HouseholdId() householdId: string, @Query() query: AnnualReportQuery) {
    return this.reports.annual(householdId, query.year ?? new Date().getUTCFullYear());
  }
}
