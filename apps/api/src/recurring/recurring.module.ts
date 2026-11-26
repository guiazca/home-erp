import { Module } from '@nestjs/common';
import { RecurringService } from './recurring.service';
import { RecurringController } from './recurring.controller';
import { ChargeTopUp } from './charge-top-up';

@Module({
  providers: [RecurringService, ChargeTopUp],
  controllers: [RecurringController],
  exports: [RecurringService],
})
export class RecurringModule {}
