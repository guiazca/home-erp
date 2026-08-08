import { Module } from '@nestjs/common';
import { DashboardController, DashboardService } from './dashboard.controller';
import { AccountsModule } from '../accounts/accounts.module';

@Module({
  imports: [AccountsModule],
  providers: [DashboardService],
  controllers: [DashboardController],
})
export class DashboardModule {}
