import { Module } from '@nestjs/common';
import { ContractsModule } from '../contracts/contracts.module';
import { InboxController, InboxService } from './inbox.controller';
import { RecurringModule } from '../recurring/recurring.module';

@Module({
  imports: [ContractsModule, RecurringModule],
  providers: [InboxService],
  controllers: [InboxController],
  exports: [InboxService],
})
export class InboxModule {}
