import { IsCivilDate, IsOptionalNotNull } from '../../../shared/validation';
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { IsEnum, IsOptional, IsString, IsUUID, Length, ValidateIf } from 'class-validator';
import { ApiReadOnlyAllowed, Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';
import { AssetsService } from './assets.service';
import { PortfoliosService } from './portfolios.service';

const ASSET_CLASSES = ['TESOURO_DIRETO', 'CDB', 'LCI', 'LCA', 'ACAO', 'FII', 'ETF', 'FUNDO', 'OUTRO'] as const;
const STATUSES = ['ACTIVE', 'ARCHIVED'] as const;
type AssetClass = (typeof ASSET_CLASSES)[number];

export class CreatePortfolioDto {
  @IsString() @Length(1, 80) name!: string;
  @IsOptional() @IsUUID() institutionId?: string;
  @IsOptional() @IsUUID() holderPersonId?: string;
}

export class UpdatePortfolioDto {
  @IsOptionalNotNull() @IsString() @Length(1, 80) name?: string;
  /** null = sem instituição. */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() institutionId?: string | null;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() holderPersonId?: string | null;
}

export class CreateAssetDto {
  @IsEnum(ASSET_CLASSES) assetClass!: AssetClass;
  @IsOptional() @IsString() @Length(1, 40) code?: string;
  @IsString() @Length(1, 120) name!: string;
  @IsOptional() @IsString() @Length(1, 120) issuer?: string;
  @IsOptional() @IsCivilDate() maturityDate?: string;
  @IsOptional() @IsString() @Length(1, 60) indexer?: string;
  @IsOptional() @IsString() @Length(1, 200) rateNote?: string;
}

/** Classe, código e moeda não são editáveis (identidade do ativo). */
export class UpdateAssetDto {
  @IsOptionalNotNull() @IsString() @Length(1, 120) name?: string;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Length(1, 120) issuer?: string | null;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsCivilDate() maturityDate?: string | null;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Length(1, 60) indexer?: string | null;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @Length(1, 200) rateNote?: string | null;
}

export class ListPortfoliosQuery {
  @IsOptional() @IsEnum(STATUSES) status?: (typeof STATUSES)[number];
}

export class ListAssetsQuery {
  @IsOptional() @IsEnum(ASSET_CLASSES) class?: AssetClass;
  @IsOptional() @IsEnum(STATUSES) status?: (typeof STATUSES)[number];
  @IsOptional() @IsString() @Length(1, 60) q?: string;
}

@Controller('finance/investments')
export class InvestmentsController {
  constructor(
    private readonly portfolios: PortfoliosService,
    private readonly assets: AssetsService,
  ) {}

  @Get('institutions')
  institutions(@HouseholdId() householdId: string) {
    return this.portfolios.listInstitutions(householdId);
  }

  @ApiReadOnlyAllowed()
  @Get('portfolios')
  listPortfolios(@HouseholdId() householdId: string, @Query() q: ListPortfoliosQuery) {
    return this.portfolios.list(householdId, q.status);
  }

  @Post('portfolios')
  createPortfolio(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreatePortfolioDto) {
    return this.portfolios.create(householdId, dto, auth.userId);
  }

  @Get('portfolios/:id')
  getPortfolio(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.portfolios.findOne(householdId, id);
  }

  @Patch('portfolios/:id')
  updatePortfolio(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePortfolioDto,
  ) {
    return this.portfolios.update(householdId, id, dto, auth.userId);
  }

  @Post('portfolios/:id/archive')
  archivePortfolio(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.portfolios.archive(householdId, id, auth.userId);
  }

  @Post('portfolios/:id/reactivate')
  reactivatePortfolio(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.portfolios.reactivate(householdId, id, auth.userId);
  }

  @ApiReadOnlyAllowed()
  @Get('assets')
  listAssets(@HouseholdId() householdId: string, @Query() q: ListAssetsQuery) {
    return this.assets.list(householdId, { assetClass: q.class, status: q.status, q: q.q });
  }

  @Post('assets')
  createAsset(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() dto: CreateAssetDto) {
    return this.assets.create(householdId, dto, auth.userId);
  }

  @Get('assets/:id')
  getAsset(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.assets.findOne(householdId, id);
  }

  @Patch('assets/:id')
  updateAsset(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAssetDto,
  ) {
    return this.assets.update(householdId, id, dto, auth.userId);
  }

  @Post('assets/:id/archive')
  archiveAsset(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.assets.archive(householdId, id, auth.userId);
  }

  @Post('assets/:id/reactivate')
  reactivateAsset(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.assets.reactivate(householdId, id, auth.userId);
  }
}
