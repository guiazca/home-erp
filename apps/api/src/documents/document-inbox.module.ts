import { Module } from '@nestjs/common';
import { DocumentInboxController } from './document-inbox.controller';
import { DocumentInboxService } from './document-inbox.service';

@Module({
  providers: [DocumentInboxService],
  controllers: [DocumentInboxController],
  exports: [DocumentInboxService],
})
export class DocumentInboxModule {}
