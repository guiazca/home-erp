import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/session.guard';
import { MaintenanceService } from './maintenance.service';

@Controller('maintenance')
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  /** Público e sem base de dados: o ecrã de manutenção consulta-o enquanto o restauro corre. */
  @Public()
  @Get()
  status(): { active: boolean; since?: string; phase?: string } {
    const s = this.maintenance.current();
    return s ? { active: true, since: s.since, phase: s.phase } : { active: false };
  }
}
