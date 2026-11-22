import { Global, Module } from '@nestjs/common';
import { MaintenanceController } from './maintenance.controller';
import { MaintenanceMiddleware } from './maintenance.middleware';
import { MaintenanceService } from './maintenance.service';
import { PrismaService } from '../prisma/prisma.service';

@Global()
@Module({
  providers: [
    {
      provide: MaintenanceService,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => {
        // Reinicia o pool quando um restauro termina (as ligações foram terminadas à força).
        const s = new MaintenanceService(process.env.MAINTENANCE_FILE, async () => {
          await prisma.$disconnect();
          await prisma.$connect();
        });
        s.start();
        return s;
      },
    },
    MaintenanceMiddleware,
  ],
  controllers: [MaintenanceController],
  exports: [MaintenanceService, MaintenanceMiddleware],
})
export class MaintenanceModule {}
