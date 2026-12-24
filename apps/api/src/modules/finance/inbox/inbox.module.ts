import { Module } from '@nestjs/common';
import { ContractsModule } from '../contracts/contracts.module';
import { InboxController, InboxService } from './inbox.controller';
import { RecurringModule } from '../recurring/recurring.module';
import { BenefitCardsModule } from '../benefit-cards/benefit-cards.module';

@Module({
  imports: [ContractsModule, RecurringModule, BenefitCardsModule],
  providers: [InboxService],
  controllers: [InboxController],
  exports: [InboxService],
})
export class InboxModule {}
