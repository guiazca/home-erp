import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, BadRequestException } from '@nestjs/common';
import { IsBoolean, IsEnum, IsIn, IsISO8601, IsOptional, IsString, IsUUID, Length, Matches, ValidateIf } from 'class-validator';
import { CalendarService, type ManualEventInput } from './calendar.service';
import { SOURCES, STATUSES, type Source, type Status } from './events';
import { Auth, HouseholdId } from '../auth/session.guard';
import type { AuthenticatedContext } from '../auth/auth.service';
import { IsOptionalNotNull } from '../shared/validation';
import { parseIso } from '../shared/dates';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONEY = /^\d{1,14}(\.\d{1,6})?$/;
const KINDS = ['TAX', 'INSURANCE', 'OTHER'] as const;
const REPEATS = ['WEEKLY', 'BIWEEKLY', 'MONTHLY', 'BIMONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL'] as const;
const STRICT = { strict: true, strictSeparator: true } as const;
const notNull = (_o: unknown, v: unknown) => v !== null;

export class CalendarQueryDto {
  @Matches(DATE) @IsISO8601(STRICT) from!: string;
  @Matches(DATE) @IsISO8601(STRICT) to!: string;
  @IsOptional() @IsUUID() personId?: string;
  @IsOptional() @IsIn(SOURCES) source?: Source;
  @IsOptional() @IsIn(STATUSES) status?: Status;
  @IsOptional() @Matches(/^[A-Za-z]{3}$/) currency?: string;
}

export class CreateEventDto {
  @IsString() @Length(1, 140) title!: string;
  @Matches(DATE) @IsISO8601(STRICT) startDate!: string;
  @IsOptional() @IsEnum(KINDS) kind?: (typeof KINDS)[number];
  @IsOptional() @IsString() @Length(0, 1000) description?: string;
  @IsOptional() @IsEnum(REPEATS) frequency?: (typeof REPEATS)[number];
  @IsOptional() @Matches(DATE) @IsISO8601(STRICT) endDate?: string;
  @IsOptional() @Matches(MONEY) amount?: string;
  @IsOptional() @Matches(/^[A-Za-z]{3}$/) currency?: string;
  @IsOptional() @IsBoolean() amountIsEstimate?: boolean;
  @IsOptional() @IsUUID() personId?: string;
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{8,80}$/) idempotencyKey?: string;
}

export class UpdateEventDto {
  @IsOptionalNotNull() @IsString() @Length(1, 140) title?: string;
  @IsOptionalNotNull() @Matches(DATE) @IsISO8601(STRICT) startDate?: string;
  @IsOptionalNotNull() @IsEnum(KINDS) kind?: (typeof KINDS)[number];
  @IsOptional() @IsString() @Length(0, 1000) description?: string | null;
  @IsOptional() @ValidateIf(notNull) @IsEnum(REPEATS) frequency?: (typeof REPEATS)[number] | null;
  @IsOptional() @ValidateIf(notNull) @Matches(DATE) @IsISO8601(STRICT) endDate?: string | null;
  @IsOptional() @ValidateIf(notNull) @Matches(MONEY) amount?: string | null;
  @IsOptional() @ValidateIf(notNull) @Matches(/^[A-Za-z]{3}$/) currency?: string | null;
  @IsOptionalNotNull() @IsBoolean() amountIsEstimate?: boolean;
  @IsOptional() @ValidateIf(notNull) @IsUUID() personId?: string | null;
  @IsOptionalNotNull() @IsBoolean() isCancelled?: boolean;
}

export class OccurrenceDto {
  /** null = back to open. */
  @IsOptional() @ValidateIf(notNull) @IsIn(['PAID', 'CANCELLED']) status?: 'PAID' | 'CANCELLED' | null;
  /** null = back to the nominal date. */
  @IsOptional() @ValidateIf(notNull) @Matches(DATE) @IsISO8601(STRICT) movedTo?: string | null;
}

const optionalDate = (value: string | null | undefined) =>
  value === undefined ? undefined : value === null ? null : parseIso(value);

@Controller('calendar')
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  @Get()
  events(@HouseholdId() householdId: string, @Query() q: CalendarQueryDto) {
    return this.calendar.events(householdId, { ...q, from: parseIso(q.from), to: parseIso(q.to) });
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

  @Put('events/:id/occurrences/:date')
  occurrence(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('date') date: string,
    @Body() dto: OccurrenceDto,
  ) {
    if (!DATE.test(date) || Number.isNaN(Date.parse(date))) throw new BadRequestException('Data inválida.');
    return this.calendar.setOccurrence(
      householdId,
      id,
      parseIso(date),
      { status: dto.status, movedTo: optionalDate(dto.movedTo) },
      auth.userId,
    );
  }
}
