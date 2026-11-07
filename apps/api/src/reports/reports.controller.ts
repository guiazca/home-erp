import { Controller, Get, Query } from '@nestjs/common';
import { IsISO8601, IsOptional } from 'class-validator';
import { ReportsService } from './reports.service';
import { HouseholdId } from '../auth/session.guard';

export class MonthlyReportQuery {
  /** Any day of the wanted month. Defaults to the current month. */
  @IsOptional() @IsISO8601() month?: string;
}

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('monthly')
  monthly(@HouseholdId() householdId: string, @Query() query: MonthlyReportQuery) {
    return this.reports.monthly(householdId, query.month ? new Date(query.month) : new Date());
  }

  @Get('balances')
  balances(@HouseholdId() householdId: string, @Query() query: MonthlyReportQuery) {
    return this.reports.balances(householdId, query.month ? new Date(query.month) : new Date());
  }
}
