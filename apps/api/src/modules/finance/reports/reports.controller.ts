import { BadRequestException, Controller, Get, Header, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { TransactionKind } from '@prisma/client';
import { ReportsService } from './reports.service';
import { endOfMonth, startOfMonth } from '../../../shared/dates';
import { Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';
import { IsCivilDate, IsCivilMonthOrDate, IsCurrencyCode } from '../../../shared/validation';

export class MonthlyReportQuery {
  /** Any day of the wanted month. Defaults to the current month. */
  @IsOptional() @IsCivilMonthOrDate() month?: string;
  /** View filter: only movements of accounts owned by this holder (pessoa titular). Never restricts access. */
  @IsOptional() @IsUUID() holderPersonId?: string;
  /** View filter: only movements paid from this account or card. */
  @IsOptional() @IsUUID() accountId?: string;
  /** View filter: only movements reported under this category. */
  @IsOptional() @IsUUID() categoryId?: string;
  /** View filter: only movements in this original currency (never converted into it). */
  @IsOptional() @IsCurrencyCode() currency?: string;
}

/** The month report's balances: only the month and the holder apply, so no other filter is accepted (FIN-60). */
export class BalancesQuery {
  /** Any day of the wanted month. Defaults to the current month. */
  @IsOptional() @IsCivilMonthOrDate() month?: string;
  /** View filter: only accounts owned by this holder (pessoa titular). Never restricts access. */
  @IsOptional() @IsUUID() holderPersonId?: string;
}

export class ExportQuery {
  /** Any day of the wanted month. Defaults to the current month. Ignored when `from`/`to` are given. */
  @IsOptional() @IsCivilMonthOrDate() month?: string;
  @IsOptional() @IsCivilDate() from?: string;
  @IsOptional() @IsCivilDate() to?: string;
  /** `simple`: one row per transaction. `ledger` (default): one row per posting. */
  @IsOptional() @IsIn(['simple', 'ledger']) mode?: 'simple' | 'ledger';
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsUUID() holderPersonId?: string;
  /** Every kind the export writes, so each one can be filtered (FIN-60). */
  @IsOptional() @IsIn(Object.values(TransactionKind)) kind?: TransactionKind;
  @IsOptional() @IsString() @Length(1, 100) search?: string;
}

export class AnnualReportQuery {
  /** Wanted year. Defaults to the current year. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(2000) @Max(2100) year?: number;
  /** View filters (issue #7). Unlike the monthly report, there is no holder filter here. */
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsCurrencyCode() currency?: string;
}

/** The view filters of an annual request, passed on as they are. */
const annualViews = (query: AnnualReportQuery) => ({ accountId: query.accountId, categoryId: query.categoryId, currency: query.currency });

function parseExportQuery(query: ExportQuery, today: Date) {
  let from: Date;
  let to: Date;
  if (query.from || query.to) {
    if (!query.from || !query.to) throw new BadRequestException({ messageCode: 'REPORT_PERIOD_INCOMPLETE' });
    from = new Date(query.from);
    to = new Date(query.to);
    if (from > to) throw new BadRequestException({ messageCode: 'REPORT_PERIOD_INVERTED' });
    if (to.getTime() - from.getTime() > 5 * 366 * 86_400_000) throw new BadRequestException({ messageCode: 'REPORT_PERIOD_TOO_LONG' });
  } else {
    const day = query.month ? new Date(query.month) : today;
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
      holderPersonId: query.holderPersonId,
      kind: query.kind,
      search: query.search,
    },
  };
}

/** What the audit trail keeps of an export: the form and the period, never the content. */
function exportDetail(form: string, from: Date, to: Date): string {
  return `${form} from=${from.toISOString().slice(0, 10)} to=${to.toISOString().slice(0, 10)}`;
}

@Controller('finance/reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('monthly')
  async monthly(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() query: MonthlyReportQuery) {
    return this.reports.monthly(householdId, await this.monthOf(householdId, query.month), auth, query.holderPersonId, {
      accountId: query.accountId,
      categoryId: query.categoryId,
      currency: query.currency,
    });
  }

  @Get('balances')
  async balances(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() query: BalancesQuery) {
    return this.reports.balances(householdId, await this.monthOf(householdId, query.month), auth, query.holderPersonId);
  }

  @Get('annual')
  async annual(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() query: AnnualReportQuery) {
    return this.reports.annual(householdId, await this.yearOf(householdId, query.year), auth, annualViews(query));
  }

  @Get('export/transactions')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="transactions.csv"')
  async exportTransactions(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() query: ExportQuery) {
    const { from, to, options } = parseExportQuery(query, await this.reports.today(householdId));
    const csv = await this.reports.exportTransactionsCsv(householdId, from, to, options, auth);
    await this.reports.recordExport(householdId, auth.userId, exportDetail('transactions.csv', from, to));
    return csv;
  }

  @Get('export/transactions.json')
  @Header('Content-Disposition', 'attachment; filename="transactions.json"')
  async exportTransactionsJson(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() query: ExportQuery) {
    const { from, to, options } = parseExportQuery(query, await this.reports.today(householdId));
    const json = await this.reports.exportTransactionsJson(householdId, from, to, options, auth);
    await this.reports.recordExport(householdId, auth.userId, exportDetail('transactions.json', from, to));
    return json;
  }

  @Get('export/annual')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="annual-report.csv"')
  async exportAnnual(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() query: AnnualReportQuery) {
    const year = await this.yearOf(householdId, query.year);
    const csv = await this.reports.exportAnnualCsv(householdId, year, auth, annualViews(query));
    await this.reports.recordExport(householdId, auth.userId, `annual.csv year=${year}`);
    return csv;
  }

  /** Only reads the household when the request leaves the date out. */
  private async monthOf(householdId: string, month?: string): Promise<Date> {
    return month ? new Date(month) : this.reports.today(householdId);
  }

  private async yearOf(householdId: string, year?: number): Promise<number> {
    return year ?? (await this.reports.today(householdId)).getUTCFullYear();
  }
}
