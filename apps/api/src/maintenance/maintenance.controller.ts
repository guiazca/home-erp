import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/session.guard';
import { MaintenanceService } from './maintenance.service';

@Controller('maintenance')
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  /** Público e sem base de dados: o ecrã de manutenção consulta-o enquanto o restauro corre. */
  @Public()
  @Get()
  status(): { active: boolean; since?: string; phase?: string; blockId?: string; drained?: boolean } {
    // `drained` is what the backup service waits for before its safety backup:
    // this process sees the block and has no work left that may still write.
    const s = this.maintenance.fresh();
    return s
      ? { active: true, since: s.since, phase: s.phase, blockId: s.blockId, drained: this.maintenance.workInFlight === 0 }
      : { active: false };
  }
}
