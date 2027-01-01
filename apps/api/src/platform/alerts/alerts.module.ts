import { Module } from '@nestjs/common';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { AlertCollector } from './alert-collector';
import { AlertSources } from './alert-sources';
import { AlertsController } from './alerts.controller';
import { AlertsService } from './alerts.service';

@Module({
  imports: [PrismaModule, MaintenanceModule],
  controllers: [AlertsController],
  providers: [
    AlertSources,
    AlertsService,
    {
      provide: AlertCollector,
      inject: [PrismaService, AlertSources, AlertsService, MaintenanceService],
      useFactory: (prisma: PrismaService, sources: AlertSources, alerts: AlertsService, maintenance: MaintenanceService) =>
        new AlertCollector(prisma, sources, alerts, maintenance),
    },
  ],
  exports: [AlertSources, AlertsService],
})
export class AlertsModule {}
