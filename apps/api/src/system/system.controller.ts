import { Controller, Get, Header, NotFoundException, Headers, UnauthorizedException } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { Public } from '../auth/session.guard';
import { loadBuildInfo, type BuildInfo } from './build-info';

const sha256 = (v: string): Buffer => createHash('sha256').update(v).digest();

/**
 * Identificação da instalação para consumidores externos (Dashboard do OnPromise).
 * Fora do guard de sessão — não há utilizador — mas com token de serviço próprio:
 * sem `SYSTEM_INFO_TOKEN` configurado o endpoint não existe (404), e a versão
 * não é divulgada a quem não tem o token (I15, fail-closed).
 */
@Controller('system')
export class SystemController {
  private readonly info: BuildInfo = loadBuildInfo();

  @Public()
  @Get('version')
  @Header('Cache-Control', 'no-store')
  version(@Headers('authorization') authorization?: string): BuildInfo {
    const expected = process.env.SYSTEM_INFO_TOKEN?.trim();
    if (!expected) throw new NotFoundException();
    const m = /^Bearer (.+)$/.exec(authorization ?? '');
    if (!m || !timingSafeEqual(sha256(m[1]!), sha256(expected))) {
      throw new UnauthorizedException({ message: 'Token inválido.', messageCode: 'SYSTEM_TOKEN_INVALID' });
    }
    return this.info;
  }
}
