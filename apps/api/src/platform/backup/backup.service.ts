import { BadGatewayException, ForbiddenException, HttpException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../../shared/id';
import { loggableError } from '../prisma/loggable-error';
import { InstanceService } from '../instance/instance.service';

export const BACKUP_NAME_RE = /^home-erp(-prerestore)?-\d{8}T\d{6}Z$/;
/** ADR-0035: backup is for the household OWNER, and also needs the instance administrator. */
const BACKUP_ROLES = new Set(['OWNER']);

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

  constructor(
    private readonly prisma: PrismaService,
    private readonly instance: InstanceService,
  ) {}

  /**
   * Backup e restauro afetam a INSTÂNCIA inteira (todas as famílias): só o
   * administrador da instância (registado em instance_settings) pode geri-los,
   * não qualquer proprietário de um household. Não confundir os dois papéis.
   */
  async assertAdmin(actor: BackupActor): Promise<void> {
    if (!BACKUP_ROLES.has(actor.role) || !(await this.instance.isAdmin(actor.userId))) {
      throw new ForbiddenException({ messageCode: 'BACKUP_ADMIN_ONLY' });
    }
  }

  async call<T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<T> {
    const baseUrl = process.env.BACKUP_AGENT_URL;
    const token = process.env.BACKUP_AGENT_TOKEN;
    if (!baseUrl || !token) {
      throw new ServiceUnavailableException({ messageCode: 'BACKUP_NOT_CONFIGURED' });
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
      throw new ServiceUnavailableException({ messageCode: 'BACKUP_SERVICE_UNREACHABLE' });
    }
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new BadGatewayException({ messageCode: 'BACKUP_SERVICE_BAD_RESPONSE' });
    }
    if (!res.ok) {
      throw new HttpException({ messageCode: 'BACKUP_SERVICE_REFUSED' }, res.status === 401 ? 502 : res.status);
    }
    return data as T;
  }

  /**
   * Writes the audit event. By default a failure is logged and the operation goes on. With
   * `required`, the operation is refused instead: a backup start or a restore must not happen
   * without its record (senior review L2-03, decision recorded in the PR).
   */
  async audit(
    householdId: string,
    actorId: string,
    action: string,
    entityId?: string,
    options: { required?: boolean } = {},
  ): Promise<void> {
    try {
      await this.prisma.auditEvent.create({
        data: { id: newId(), householdId, actorType: 'HUMAN', actorId, action, entityType: 'Backup', entityId: entityId ?? householdId },
      });
    } catch (e) {
      const { error, code } = loggableError(e);
      this.logger.warn(`audit_failed ${action}: ${code ? `${error} ${code}` : error}`);
      if (options.required) throw new ServiceUnavailableException({ messageCode: 'BACKUP_AUDIT_UNAVAILABLE' });
    }
  }
}
