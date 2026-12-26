import { IsCivilDate, IsCurrencyCode, IsOptionalNotNull } from '../../../shared/validation';
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { IsEnum, ValidateIf, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import { AccountsService } from './accounts.service';
import { presentAccount } from './account-view';
import { ApiReadOnlyAllowed, Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';

const ACCOUNT_KINDS = ['ASSET', 'LIABILITY'] as const;
const ACCOUNT_TYPES = ['CHECKING', 'SAVINGS', 'CASH', 'WALLET', 'DIGITAL', 'CREDIT_CARD', 'LOAN', 'MORTGAGE', 'OTHER'] as const;

/** Without the characters of the mask the API shows. */
const IBAN_UNMASKED = /^[^*•]*$/;

export class CreateAccountDto {
  @IsString() @Length(1, 100) name!: string;
  @IsEnum(ACCOUNT_KINDS) kind!: (typeof ACCOUNT_KINDS)[number];
  @IsEnum(ACCOUNT_TYPES) type!: (typeof ACCOUNT_TYPES)[number];

  @IsCurrencyCode()
  currency!: string;

  @IsOptional() @Matches(/^[A-Za-z]{2}$/) country?: string;
  @IsOptional() @IsUUID() institutionId?: string;
  /** Nome livre: a instituição é encontrada ou criada no agregado. */
  @IsOptional() @IsString() @Length(1, 100) institutionName?: string;
  @IsOptional() @IsUUID() holderPersonId?: string;

  /** String, nunca number — a precisão não sobrevive a JSON como número. */
  @IsOptional()
  @Matches(/^-?\d{1,14}(\.\d{1,6})?$/, { message: 'VALIDATION_OPENING_BALANCE_INVALID' })
  openingBalance?: string;

  @IsOptional() @IsCivilDate() openingBalanceDate?: string;
  @IsOptional() @IsString() @Length(1, 40) @Matches(IBAN_UNMASKED, { message: 'VALIDATION_IBAN_MASKED' }) iban?: string;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
}

export class UpdateAccountDto {
  @IsOptionalNotNull() @IsString() @Length(1, 100) name?: string;
  @IsOptional() @IsString() @Length(0, 1000) notes?: string;
  /** null = shared by the household (no holder). */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() holderPersonId?: string | null;
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @Length(1, 40)
  @Matches(IBAN_UNMASKED, { message: 'VALIDATION_IBAN_MASKED' })
  iban?: string | null;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() institutionId?: string | null;
  /** null = sem instituição. */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Length(1, 100) institutionName?: string | null;
  /** Só aceite enquanto a conta não tem movimentos. */
  @IsOptionalNotNull()
  @Matches(/^-?\d{1,14}(\.\d{1,6})?$/, { message: 'VALIDATION_OPENING_BALANCE_INVALID' })
  openingBalance?: string;
  /** Version for optimistic concurrency control (ISO 8601 timestamp). Prevents lost updates. */
  @IsOptional() @IsString() expectedUpdatedAt?: string;
}

@Controller('finance/accounts')
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @ApiReadOnlyAllowed()
  @Get()
  list(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext) {
    return this.accounts.listWithBalances(householdId, auth);
  }

  @ApiReadOnlyAllowed()
  @Get('totals')
  totals(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext) {
    return this.accounts.totalsByCurrency(householdId, auth);
  }

  @Get(':id')
  async findOne(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    return presentAccount(await this.accounts.findVisible(householdId, id, auth));
  }

  @Post()
  async create(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateAccountDto) {
    const account = await this.accounts.create(
      householdId,
      {
        ...dto,
        openingBalanceDate: dto.openingBalanceDate ? new Date(dto.openingBalanceDate) : undefined,
      },
      auth.userId,
    );
    return presentAccount(account);
  }

  @Patch(':id')
  async update(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAccountDto,
  ) {
    await this.accounts.assertVisible(householdId, id, auth);
    const account = await this.accounts.update(
      householdId,
      id,
      {
        name: dto.name,
        notes: dto.notes,
        iban: dto.iban,
        institutionId: dto.institutionId,
        institutionName: dto.institutionName,
        openingBalance: dto.openingBalance,
        holderPersonId: dto.holderPersonId,
        expectedUpdatedAt: dto.expectedUpdatedAt,
      },
      auth.userId,
    );
    return presentAccount(account);
  }

  @Post(':id/archive')
  async archive(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.accounts.assertVisible(householdId, id, auth);
    return this.accounts.archive(householdId, id, auth.userId);
  }

  @Post(':id/reactivate')
  async reactivate(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.accounts.assertVisible(householdId, id, auth);
    return this.accounts.reactivate(householdId, id, auth.userId);
  }
}
