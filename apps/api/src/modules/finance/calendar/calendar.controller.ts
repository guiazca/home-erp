import { Type } from 'class-transformer';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  BadRequestException,
} from '@nestjs/common';
import { IsBoolean, IsEnum, IsIn, IsInt, IsOptional, Max, Min, IsString, IsUUID, Length, Matches, ValidateIf } from 'class-validator';
import { CalendarService, type ManualEventInput } from './calendar.service';
import { DEFAULT_ALERT_DAYS, SOURCES, STATUSES, type Source, type Status } from './events';
import { ApiReadOnlyAllowed, Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';
import { IsCivilDate, IsCurrencyCode, IsOptionalNotNull, isCivilDate } from '../../../shared/validation';
import { parseIso } from '../../../shared/dates';
import { FISCAL_CATALOGUE } from './fiscal-catalogue';

const MONEY = /^\d{1,14}(\.\d{1,6})?$/;
const KINDS = ['TAX', 'INSURANCE', 'OTHER'] as const;
const REPEATS = ['WEEKLY', 'BIWEEKLY', 'MONTHLY', 'BIMONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL'] as const;
const notNull = (_o: unknown, v: unknown) => v !== null;

export class CalendarQueryDto {
  @IsCivilDate() from!: string;
  @IsCivilDate() to!: string;
  @IsOptional() @IsUUID() personId?: string;
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @IsIn(SOURCES) source?: Source;
  @IsOptional() @IsIn(STATUSES) status?: Status;
  @IsOptional() @IsCurrencyCode() currency?: string;
}

export class CalendarAlertsQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(60) days?: number;
}

export class CreateEventDto {
  @IsString() @Length(1, 140) title!: string;
  @IsCivilDate() startDate!: string;
  @IsOptional() @IsEnum(KINDS) kind?: (typeof KINDS)[number];
  @IsOptional() @IsString() @Length(0, 1000) description?: string;
  @IsOptional() @IsEnum(REPEATS) frequency?: (typeof REPEATS)[number];
  @IsOptional() @IsCivilDate() endDate?: string;
  @IsOptional() @Matches(MONEY) amount?: string;
  @IsOptional() @IsCurrencyCode() currency?: string;
  @IsOptional() @IsBoolean() amountIsEstimate?: boolean;
  @IsOptional() @IsUUID() personId?: string;
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{8,80}$/) idempotencyKey?: string;
}

export class UpdateEventDto {
  @IsOptionalNotNull() @IsString() @Length(1, 140) title?: string;
  @IsOptionalNotNull() @IsCivilDate() startDate?: string;
  @IsOptionalNotNull() @IsEnum(KINDS) kind?: (typeof KINDS)[number];
  @IsOptional() @IsString() @Length(0, 1000) description?: string | null;
  @IsOptional() @ValidateIf(notNull) @IsEnum(REPEATS) frequency?: (typeof REPEATS)[number] | null;
  @IsOptional() @ValidateIf(notNull) @IsCivilDate() endDate?: string | null;
  @IsOptional() @ValidateIf(notNull) @Matches(MONEY) amount?: string | null;
  @IsOptional() @ValidateIf(notNull) @IsCurrencyCode() currency?: string | null;
  @IsOptionalNotNull() @IsBoolean() amountIsEstimate?: boolean;
  @IsOptional() @ValidateIf(notNull) @IsUUID() personId?: string | null;
  @IsOptionalNotNull() @IsBoolean() isCancelled?: boolean;
}

export class OccurrenceDto {
  /** null = back to open. */
  @IsOptional() @ValidateIf(notNull) @IsIn(['PAID', 'CANCELLED']) status?: 'PAID' | 'CANCELLED' | null;
  /** null = back to the nominal date. */
  @IsOptional() @ValidateIf(notNull) @IsCivilDate() movedTo?: string | null;
}

const optionalDate = (value: string | null | undefined) => (value === undefined ? undefined : value === null ? null : parseIso(value));

@Controller('finance/calendar')
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  @ApiReadOnlyAllowed()
  @Get()
  events(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() q: CalendarQueryDto) {
    return this.calendar.events(householdId, { ...q, from: parseIso(q.from), to: parseIso(q.to) }, new Date(), auth);
  }

  /**
   * Twelve-month commitments by month, currency, person and account (issue #2). Not on the
   * read-only MCP allow-list: adding it is a security decision (ADR-0034), not part of this change.
   */
  @Get('projection')
  projection(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() q: CalendarQueryDto) {
    return this.calendar.projection(householdId, { ...q, from: parseIso(q.from), to: parseIso(q.to) }, new Date(), auth);
  }

  /** Reference list of annual tax obligations by country. Static: no household data. */
  @Get('fiscal-catalogue')
  fiscalCatalogue() {
    return FISCAL_CATALOGUE;
  }

  @Get('alerts')
  alerts(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Query() q: CalendarAlertsQueryDto) {
    return this.calendar.deadlineAlerts(householdId, q.days ?? DEFAULT_ALERT_DAYS, auth);
  }

  @Get('events/:id')
  get(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.calendar.getManual(householdId, id);
  }

  @Post('events')
  create(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateEventDto) {
    return this.calendar.createManual(
      householdId,
      { ...dto, startDate: parseIso(dto.startDate), endDate: dto.endDate ? parseIso(dto.endDate) : null },
      auth.userId,
    );
  }

  @Patch('events/:id')
  update(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEventDto,
  ) {
    const input: ManualEventInput = {
      ...dto,
      startDate: dto.startDate ? parseIso(dto.startDate) : undefined,
      endDate: optionalDate(dto.endDate),
    };
    return this.calendar.updateManual(householdId, id, input, auth.userId);
  }

  @Delete('events/:id')
  @HttpCode(204)
  remove(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.calendar.deleteManual(householdId, id, auth.userId);
  }

  @Post('events/:id/end-series')
  @HttpCode(200)
  endSeries(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.calendar.endSeries(householdId, id, new Date(), auth.userId);
  }

  @Put('events/:id/occurrences/:date')
  occurrence(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('date') date: string,
    @Body() dto: OccurrenceDto,
  ) {
    if (!isCivilDate(date)) throw new BadRequestException({ messageCode: 'CALENDAR_DATE_INVALID' });
    return this.calendar.setOccurrence(
      householdId,
      id,
      parseIso(date),
      { status: dto.status, movedTo: optionalDate(dto.movedTo) },
      auth.userId,
    );
  }
}
