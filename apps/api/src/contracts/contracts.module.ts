import { Module } from '@nestjs/common';
import { BillAuditController, ContractsController } from './contracts.controller';
import { ContractsService } from './contracts.service';
import { ContractAuditService } from './contract-audit.service';
import { BillAdjustmentsService } from './bill-adjustments.service';

@Module({
  providers: [ContractsService, ContractAuditService, BillAdjustmentsService],
  controllers: [ContractsController, BillAuditController],
  exports: [ContractAuditService, BillAdjustmentsService],
})
export class ContractsModule {}
