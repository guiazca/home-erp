import { Module } from '@nestjs/common';
import { BillAuditController, ContractsController } from './contracts.controller';
import { ContractsService } from './contracts.service';
import { ContractAuditService } from './contract-audit.service';

@Module({
  providers: [ContractsService, ContractAuditService],
  controllers: [ContractsController, BillAuditController],
})
export class ContractsModule {}
