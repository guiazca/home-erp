import { Module } from '@nestjs/common';
import { AlertSources } from '../../../platform/alerts/alert-sources';
import { AlertsModule } from '../../../platform/alerts/alerts.module';
import { MaintenanceModule } from '../../../platform/maintenance/maintenance.module';
import { MaintenanceService } from '../../../platform/maintenance/maintenance.service';
import { PrismaModule } from '../../../platform/prisma/prisma.module';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { CalendarModule } from '../calendar/calendar.module';
import { CalendarService } from '../calendar/calendar.service';
import { BudgetsModule } from '../budgets/budgets.module';
import { BudgetsService } from '../budgets/budgets.service';
import { FinanceChecksScheduler } from '../inbox/finance-checks.scheduler';
import { InboxModule } from '../inbox/inbox.module';
import { InboxService } from '../inbox/inbox.controller';
import { FinanceAlertSource } from './finance-alert-source';

/** Finance's alerts: the source the platform asks, and the daily checks that feed it. */
@Module({
  imports: [PrismaModule, AlertsModule, CalendarModule, InboxModule, MaintenanceModule, BudgetsModule],
  providers: [
    {
      provide: FinanceAlertSource,
      inject: [PrismaService, CalendarService, BudgetsService, AlertSources],
      useFactory: (prisma: PrismaService, calendar: CalendarService, budgets: BudgetsService, sources: AlertSources) => {
        const source = new FinanceAlertSource(prisma, calendar, budgets);
        sources.register(source);
        return source;
      },
    },
    {
      provide: FinanceChecksScheduler,
      inject: [PrismaService, InboxService, MaintenanceService],
      useFactory: (prisma: PrismaService, inbox: InboxService, maintenance: MaintenanceService) =>
        new FinanceChecksScheduler({ prisma, inbox, maintenance }),
    },
  ],
})
export class FinanceAlertsModule {}
