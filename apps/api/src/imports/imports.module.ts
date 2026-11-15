import { Module } from '@nestjs/common';
import { ImportsService } from './imports.service';
import { ImportsController } from './imports.controller';
import { LedgerModule } from '../ledger/ledger.module';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [LedgerModule, StorageModule],
  providers: [ImportsService],
  controllers: [ImportsController],
  exports: [ImportsService],
})
export class ImportsModule {}
