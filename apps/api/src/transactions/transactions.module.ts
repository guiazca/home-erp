import { Module } from '@nestjs/common';
import { TransactionsService } from './transactions.service';
import { TransactionsController } from './transactions.controller';
import { LedgerModule } from '../ledger/ledger.module';
import { CardsModule } from '../cards/cards.module';
import { ContractsModule } from '../contracts/contracts.module';
import { RefundsModule } from '../refunds/refunds.module';

@Module({
  imports: [LedgerModule, CardsModule, ContractsModule, RefundsModule],
  providers: [TransactionsService],
  controllers: [TransactionsController],
  exports: [TransactionsService],
})
export class TransactionsModule {}
