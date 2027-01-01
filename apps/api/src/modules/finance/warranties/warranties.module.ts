import { Module } from '@nestjs/common';
import { WarrantiesController } from './warranties.controller';
import { WarrantiesService } from './warranties.service';

@Module({
  providers: [WarrantiesService],
  controllers: [WarrantiesController],
  exports: [WarrantiesService],
})
export class WarrantiesModule {}
