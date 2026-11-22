import {
  BadGatewayException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';

export const BACKUP_NAME_RE = /^home-erp(-prerestore)?-\d{8}T\d{6}Z$/;
const ADMIN_ROLES = new Set(['OWNER', 'ADMIN']);

export interface BackupActor {
  userId: string;
  role: string;
}

/**
 * Proxy autenticado para o serviço auxiliar de backup. A API não executa
 * nada no servidor: valida quem pede, valida o formato do pedido e reencaminha
 * por HTTP interno com um token. Os caminhos nunca passam por aqui.
 */
@Injectable()
export class BackupService {
  private readonly logger = new Logger(BackupService.name);

  /** Substituível nos testes. */
  fetchImpl: typeof fetch = (...args) => fetch(...args);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Backup e restauro afetam a INSTÂNCIA inteira (todas as famílias), por isso
   * não bastam o papel de proprietário: só o administrador da instância — o
   * primeiro utilizador registado — pode geri-los. Assim, uma conta criada
   * depois (o registo está aberto) nunca descarrega nem substitui os dados.
   */
  async assertAdmin(actor: BackupActor): Promise<void> {
    if (!ADMIN_ROLES.has(actor.role)) {
      throw new ForbiddenException('Apenas o administrador da instância gere os backups.');
    }
    const first = await this.prisma.user.findFirst({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } });
    if (!first || first.id !== actor.userId) {
      throw new ForbiddenException('Apenas o administrador da instância gere os backups.');
    }
  }

  async call<T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<T> {
    const baseUrl = process.env.BACKUP_AGENT_URL;
    const token = process.env.BACKUP_AGENT_TOKEN;
    if (!baseUrl || !token) {
      throw new ServiceUnavailableException('O serviço de backup não está configurado neste ambiente.');
    }
    let res: Response;
    try {
      res = await this.fetchImpl(`${baseUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new ServiceUnavailableException('O serviço de backup não está acessível. Verifique o contentor backup-agent.');
    }
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new BadGatewayException('Resposta inválida do serviço de backup.');
    }
    if (!res.ok) {
      const msg = (data as { message?: string } | null)?.message ?? 'O serviço de backup recusou o pedido.';
      throw new HttpException(msg, res.status === 401 ? 502 : res.status);
    }
    return data as T;
  }

  async audit(householdId: string, actorId: string, action: string, entityId?: string): Promise<void> {
    try {
      await this.prisma.auditEvent.create({
        data: { id: newId(), householdId, actorType: 'HUMAN', actorId, action, entityType: 'Backup', entityId: entityId ?? householdId },
      });
    } catch (e) {
      this.logger.warn(`audit_failed ${action}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
