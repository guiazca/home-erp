import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
  StreamableFile,
  Query,
} from '@nestjs/common';
import type { Response } from 'express';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { Auth, HouseholdId } from '../../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../../platform/auth/auth.service';
import { toUpload } from '../../../platform/attachments/attachment-upload';
import { MAX_PRODUCT_NAME_LENGTH, WARRANTY_KINDS, WarrantiesService, type ProductView, type WarrantyKindValue } from './warranties.service';

class WarrantyBody {
  @IsIn([...WARRANTY_KINDS])
  kind!: WarrantyKindValue;

  @IsString()
  startDate!: string;

  @IsString()
  endDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

class ProductBody {
  @IsString()
  @MaxLength(MAX_PRODUCT_NAME_LENGTH)
  name!: string;

  @IsOptional() @IsString() @MaxLength(100) brand?: string | null;
  @IsOptional() @IsString() @MaxLength(100) model?: string | null;
  @IsOptional() @IsString() @MaxLength(200) storeName?: string | null;
  @IsOptional() @IsString() purchaseDate?: string | null;
  @IsOptional() @IsString() deliveryDate?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => WarrantyBody)
  warranties?: WarrantyBody[];
}

class ProductPatchBody {
  @IsOptional() @IsString() @MaxLength(MAX_PRODUCT_NAME_LENGTH) name?: string;
  @IsOptional() @IsString() @MaxLength(100) brand?: string | null;
  @IsOptional() @IsString() @MaxLength(100) model?: string | null;
  @IsOptional() @IsString() @MaxLength(200) storeName?: string | null;
  @IsOptional() @IsString() purchaseDate?: string | null;
  @IsOptional() @IsString() deliveryDate?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string | null;
  @IsOptional() @IsUUID() transactionId?: string | null;
}

/** Products and warranties of the household. Writes need a role that can write (session guard). */
@Controller('finance/warranties')
export class WarrantiesController {
  constructor(private readonly warranties: WarrantiesService) {}

  @Get()
  list(@HouseholdId() householdId: string): Promise<{ today: string; products: ProductView[] }> {
    return this.warranties.list(householdId);
  }

  @Post('products')
  create(@HouseholdId() householdId: string, @Auth() auth: AuthenticatedContext, @Body() body: ProductBody): Promise<ProductView> {
    return this.warranties.createProduct(householdId, body, new Date(), auth.userId);
  }

  @Patch('products/:id')
  update(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ProductPatchBody,
  ): Promise<ProductView> {
    return this.warranties.updateProduct(householdId, id, body, new Date(), auth.userId);
  }

  /** The invoice or receipt as a binary body (PDF, PNG or JPEG); the file name comes in X-File-Name. */
  @Post('products/:id/invoice')
  uploadInvoice(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('content-type') contentType: string | undefined,
    @Headers('x-file-name') fileName: string | undefined,
    @Query('label') label: string | undefined,
    @Body() body: unknown,
  ): Promise<ProductView> {
    return this.warranties.setInvoice(householdId, id, toUpload(body, contentType, fileName, label), auth.userId);
  }

  @Get('products/:id/invoice')
  async downloadInvoice(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.warranties.invoice(householdId, id);
    res.set({
      'Content-Type': file.mimeType,
      // Sempre como transferência: o navegador nunca interpreta o ficheiro como página.
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      'Content-Length': String(file.bytes.length),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    return new StreamableFile(file.bytes);
  }

  @Delete('products/:id')
  @HttpCode(204)
  async remove(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.warranties.deleteProduct(householdId, id, auth.userId);
  }

  @Post('products/:id/warranties')
  addWarranty(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: WarrantyBody,
  ): Promise<ProductView> {
    return this.warranties.addWarranty(householdId, id, body, new Date(), auth.userId);
  }

  @Delete('warranties/:id')
  @HttpCode(204)
  async removeWarranty(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.warranties.deleteWarranty(householdId, id, auth.userId);
  }
}
