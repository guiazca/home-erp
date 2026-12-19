import { Module } from '@nestjs/common';
import { BenefitCardsController } from './benefit-cards.controller';
import { BenefitCardsService } from './benefit-cards.service';
import { LedgerModule } from '../ledger/ledger.module';
import { AccountsModule } from '../accounts/accounts.module';
import { ContractsModule } from '../contracts/contracts.module';

@Module({
  imports: [LedgerModule, AccountsModule, ContractsModule],
  providers: [BenefitCardsService],
  controllers: [BenefitCardsController],
  exports: [BenefitCardsService],
})
export class BenefitCardsModule {}
