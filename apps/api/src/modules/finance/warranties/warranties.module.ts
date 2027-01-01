import { Module } from '@nestjs/common';
import { AttachmentsModule } from '../../../platform/attachments/attachments.module';
import { WarrantiesController } from './warranties.controller';
import { WarrantiesService } from './warranties.service';

@Module({
  imports: [AttachmentsModule],
  providers: [WarrantiesService],
  controllers: [WarrantiesController],
  exports: [WarrantiesService],
})
export class WarrantiesModule {}
