import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { PAGE_MAX } from './cursor-page';

/** Query of a cursor-paged list (DE-12, issue #173). The limit is capped by PAGE_MAX. */
export class PageQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(PAGE_MAX) limit?: number;
  @IsOptional() @IsUUID() cursor?: string;
}
