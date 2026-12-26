import { Module } from '@nestjs/common';
import { DashboardController, DashboardService } from './dashboard.controller';
import { AccountsModule } from '../accounts/accounts.module';
import { CalendarModule } from '../calendar/calendar.module';
import { ReportsModule } from '../reports/reports.module';

@Module({
  imports: [AccountsModule, CalendarModule, ReportsModule],
  providers: [DashboardService],
  controllers: [DashboardController],
})
export class DashboardModule {}
