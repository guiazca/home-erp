import { Module } from '@nestjs/common';
import { DashboardController, DashboardService } from './dashboard.controller';
import { AccountsModule } from '../accounts/accounts.module';
import { CalendarModule } from '../calendar/calendar.module';

@Module({
  imports: [AccountsModule, CalendarModule],
  providers: [DashboardService],
  controllers: [DashboardController],
})
export class DashboardModule {}
