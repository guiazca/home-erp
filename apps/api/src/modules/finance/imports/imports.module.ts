import { Module } from '@nestjs/common';
import { ImportsService } from './imports.service';
import { ImportsController } from './imports.controller';
import { LedgerModule } from '../ledger/ledger.module';
import { StorageModule } from '../../../platform/storage/storage.module';
import { CardsModule } from '../cards/cards.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { ContractsModule } from '../contracts/contracts.module';

@Module({
  imports: [LedgerModule, StorageModule, CardsModule, TransactionsModule, ContractsModule],
  providers: [ImportsService],
  controllers: [ImportsController],
  exports: [ImportsService],
})
export class ImportsModule {}
