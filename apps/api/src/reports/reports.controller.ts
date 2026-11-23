import { BadRequestException, Controller, Get, Header, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { ReportsService } from './reports.service';
import { endOfMonth, startOfMonth } from '../shared/dates';
import { HouseholdId } from '../auth/session.guard';

export class MonthlyReportQuery {
  /** Any day of the wanted month. Defaults to the current month. */
  @IsOptional() @IsISO8601() month?: string;
  /** View filter: only movements of accounts owned by this membership. Never restricts access. */
  @IsOptional() @IsUUID() ownerMembershipId?: string;
}

export class ExportQuery {
  /** Any day of the wanted month. Defaults to the current month. Ignored when `from`/`to` are given. */
  @IsOptional() @IsISO8601() month?: string;
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
  /** `simple`: one row per transaction. `ledger` (default): one row per posting. */
  @IsOptional() @IsIn(['simple', 'ledger']) mode?: 'simple' | 'ledger';
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsUUID() ownerMembershipId?: string;
  @IsOptional() @IsIn(['EXPENSE', 'INCOME', 'TRANSFER', 'CARD_PAYMENT']) kind?: string;
  @IsOptional() @IsString() @Length(1, 100) search?: string;
}

export class AnnualReportQuery {
  /** Wanted year. Defaults to the current year. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(2000) @Max(2100) year?: number;
}

function parseExportQuery(query: ExportQuery) {
  let from: Date;
  let to: Date;
  if (query.from || query.to) {
    if (!query.from || !query.to) throw new BadRequestException('Indique from e to em conjunto.');
    from = new Date(query.from);
    to = new Date(query.to);
    if (from > to) throw new BadRequestException('A data inicial é posterior à final.');
    if (to.getTime() - from.getTime() > 5 * 366 * 86_400_000) throw new BadRequestException('O período máximo é de 5 anos.');
  } else {
    const day = query.month ? new Date(query.month) : new Date();
    from = startOfMonth(day);
    to = endOfMonth(day);
  }
  return {
    from,
    to,
    options: {
      mode: query.mode,
      accountId: query.accountId,
      categoryId: query.categoryId,
      ownerMembershipId: query.ownerMembershipId,
      kind: query.kind,
      search: query.search,
    },
  };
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

  @Get('export/transactions')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="transactions.csv"')
  exportTransactions(@HouseholdId() householdId: string, @Query() query: ExportQuery) {
    const { from, to, options } = parseExportQuery(query);
    return this.reports.exportTransactionsCsv(householdId, from, to, options);
  }

  @Get('export/transactions.json')
  @Header('Content-Disposition', 'attachment; filename="transactions.json"')
  exportTransactionsJson(@HouseholdId() householdId: string, @Query() query: ExportQuery) {
    const { from, to, options } = parseExportQuery(query);
    return this.reports.exportTransactionsJson(householdId, from, to, options);
  }

  @Get('export/annual')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="annual-report.csv"')
  exportAnnual(@HouseholdId() householdId: string, @Query() query: AnnualReportQuery) {
    return this.reports.exportAnnualCsv(householdId, query.year ?? new Date().getUTCFullYear());
  }
}
