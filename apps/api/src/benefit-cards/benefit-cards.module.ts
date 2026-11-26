import { Module } from '@nestjs/common';
import { BenefitCardsController } from './benefit-cards.controller';
import { BenefitCardsService } from './benefit-cards.service';
import { LedgerModule } from '../ledger/ledger.module';
import { AccountsModule } from '../accounts/accounts.module';

@Module({
  imports: [LedgerModule, AccountsModule],
  providers: [BenefitCardsService],
  controllers: [BenefitCardsController],
})
export class BenefitCardsModule {}
