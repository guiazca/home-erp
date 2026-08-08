import { Module } from '@nestjs/common';
import { BillsService } from './bills.service';
import { BillsController, ProvidersController, ProvidersService } from './bills.controller';

@Module({
  providers: [BillsService, ProvidersService],
  controllers: [BillsController, ProvidersController],
  exports: [BillsService],
})
export class BillsModule {}
