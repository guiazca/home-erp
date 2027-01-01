import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { IsArray, IsIn, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { HouseholdId } from '../../../platform/auth/session.guard';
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
  create(@HouseholdId() householdId: string, @Body() body: ProductBody): Promise<ProductView> {
    return this.warranties.createProduct(householdId, body);
  }

  @Patch('products/:id')
  update(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: ProductPatchBody): Promise<ProductView> {
    return this.warranties.updateProduct(householdId, id, body);
  }

  @Delete('products/:id')
  @HttpCode(204)
  async remove(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.warranties.deleteProduct(householdId, id);
  }

  @Post('products/:id/warranties')
  addWarranty(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: WarrantyBody,
  ): Promise<ProductView> {
    return this.warranties.addWarranty(householdId, id, body);
  }

  @Delete('warranties/:id')
  @HttpCode(204)
  async removeWarranty(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.warranties.deleteWarranty(householdId, id);
  }
}
