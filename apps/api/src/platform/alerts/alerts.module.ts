import { Module } from '@nestjs/common';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { AlertCollector } from './alert-collector';
import { AlertSources } from './alert-sources';
import { AlertsController } from './alerts.controller';
import { AlertsService } from './alerts.service';
import { PlatformAlertSource } from './platform-alert-source';

@Module({
  imports: [PrismaModule, MaintenanceModule],
  controllers: [AlertsController],
  providers: [
    AlertSources,
    AlertsService,
    {
      // The platform's own alerts: account security, new devices, background tasks that gave up.
      provide: PlatformAlertSource,
      inject: [PrismaService, AlertSources],
      useFactory: (prisma: PrismaService, sources: AlertSources) => {
        const source = new PlatformAlertSource(prisma);
        sources.register(source);
        return source;
      },
    },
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
