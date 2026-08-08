import { Module } from '@nestjs/common';
import { InboxController, InboxService } from './inbox.controller';
import { RecurringModule } from '../recurring/recurring.module';

@Module({
  imports: [RecurringModule],
  providers: [InboxService],
  controllers: [InboxController],
  exports: [InboxService],
})
export class InboxModule {}
