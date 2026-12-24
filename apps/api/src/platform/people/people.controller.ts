import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsObject, IsOptional, IsString, Length, Matches, ValidateNested } from 'class-validator';
import { PeopleService } from './people.service';
import { LANGUAGES, ProfileService, START_PAGES } from './profile.service';
import { Auth, HouseholdId, AllowedForReadOnly } from '../auth/session.guard';
import type { AuthenticatedContext } from '../auth/auth.service';
import { IsCurrencyCode, IsOptionalNotNull } from '../../shared/validation';

export class CreatePersonDto {
  @IsString() @Length(1, 100) displayName!: string;
  @IsOptional() @IsString() @Length(1, 40) relationship?: string;
}

export class UpdatePersonDto {
  @IsOptionalNotNull() @IsString() @Length(1, 100) displayName?: string;
  @IsOptional() @IsString() @Length(1, 40) relationship?: string | null;
  @IsOptionalNotNull() @IsBoolean() isActive?: boolean;
}

export class PreferencesDto {
  @IsOptional() @Matches(/^[A-Za-z]{2}$/) country?: string | null;
  @IsOptional() @IsIn(LANGUAGES) language?: string | null;
  @IsOptional() @IsCurrencyCode() currency?: string | null;
  @IsOptional() @IsString() @Length(1, 60) timezone?: string | null;
  @IsOptional() @IsIn(START_PAGES) startPage?: string | null;
}

export class UpdateProfileDto {
  @IsOptionalNotNull() @IsString() @Length(1, 100) displayName?: string;
  @IsOptionalNotNull() @IsObject() @ValidateNested() @Type(() => PreferencesDto) preferences?: PreferencesDto;
}

@Controller('people')
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get()
  list(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext) {
    return this.people.list(householdId, auth.userId);
  }

  @Post()
  create(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreatePersonDto) {
    return this.people.create(householdId, dto, auth.userId);
  }

  @Patch(':id')
  update(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePersonDto,
  ) {
    return this.people.update(householdId, id, dto, auth.userId);
  }
}

/** Only ever the caller's own profile: the user id comes from the session. */
@Controller('profile')
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get()
  get(@Auth() auth: AuthenticatedContext) {
    return this.profile.get(auth.userId, auth.householdId);
  }

  @Patch()
  @AllowedForReadOnly()
  update(@Auth() auth: AuthenticatedContext, @Body() dto: UpdateProfileDto) {
    return this.profile.update(auth.userId, auth.householdId, dto);
  }
}
