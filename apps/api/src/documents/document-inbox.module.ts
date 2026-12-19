import { Module } from '@nestjs/common';
import { DocumentInboxController } from './document-inbox.controller';
import { DocumentInboxService } from './document-inbox.service';
import { TransactionsModule } from '../transactions/transactions.module';

@Module({
  imports: [TransactionsModule],
  providers: [DocumentInboxService],
  controllers: [DocumentInboxController],
  exports: [DocumentInboxService],
})
export class DocumentInboxModule {}
