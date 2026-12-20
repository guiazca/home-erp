import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../auth/session.guard';

/**
 * Endpoints operacionais. Não devolvem dados privados nem detalhes de
 * configuração. Ver estratégia da API.
 */
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get('live')
  live(): { status: string } {
    return { status: 'ok' };
  }

  @Public()
  @Get('ready')
  async ready(): Promise<{ status: string; database: string }> {
    const dbHealthy = await this.prisma.isHealthy();
    if (!dbHealthy) {
      throw new ServiceUnavailableException({ message: 'Base de dados indisponível.', messageCode: 'HEALTH_DATABASE_UNAVAILABLE' });
    }
    return { status: 'ok', database: 'ok' };
  }
}
