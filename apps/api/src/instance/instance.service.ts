import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { newId } from '../shared/id';
import { installationEvidence, markInstallation, storageDir } from './installation';

export interface InstanceView {
  registrationOpen: boolean;
  /** O utilizador autenticado é o administrador da INSTÂNCIA (não confundir com papéis de household). */
  isInstanceAdmin: boolean;
}

/**
 * Definições da instância: quem a administra e se o cadastro público está
 * aberto. Vivem na base de dados (persistem a reinícios); a linha única é
 * criada pela migration.
 */
@Injectable()
export class InstanceService {
  private readonly logger = new Logger(InstanceService.name);

  constructor(private readonly prisma: PrismaService) {}

  async settings(client: Prisma.TransactionClient | PrismaService = this.prisma) {
    return client.instanceSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {}, select: { registrationOpen: true, adminUserId: true } });
  }

  async isAdmin(userId: string): Promise<boolean> {
    const s = await this.settings();
    return s.adminUserId !== null && s.adminUserId === userId;
  }

  async view(userId: string): Promise<InstanceView> {
    const s = await this.settings();
    return { registrationOpen: s.registrationOpen, isInstanceAdmin: s.adminUserId === userId };
  }

  /** Estado público: sem utilizadores o cadastro está aberto (primeiro administrador), salvo numa instalação que perdeu a base. */
  async publicRegistrationOpen(): Promise<boolean> {
    const [s, users] = await Promise.all([this.settings(), this.prisma.user.count()]);
    return users === 0 ? !(await this.lostDatabase()) : s.registrationOpen;
  }

  /**
   * For a database without users: whether this installation already had data, so
   * that nobody may become its administrator. The startup check refuses first;
   * this covers a database emptied while the API runs. Production only: a
   * development database is reset at will. In doubt, it is lost.
   */
  async lostDatabase(): Promise<boolean> {
    if (process.env.NODE_ENV !== 'production') return false;
    try {
      return await installationEvidence(storageDir());
    } catch {
      return true;
    }
  }

  /** Writes the mark outside the database. A failure is logged: the account exists. */
  async recordInstallation(): Promise<void> {
    if (process.env.NODE_ENV !== 'production') return;
    try {
      await markInstallation(storageDir());
    } catch (error) {
      this.logger.error(`installation_mark_failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async setRegistration(actor: { userId: string; householdId: string }, open: boolean): Promise<InstanceView> {
    if (!(await this.isAdmin(actor.userId))) {
      throw new ForbiddenException({ message: 'Apenas o administrador da instância pode alterar o cadastro de utilizadores.', messageCode: 'INSTANCE_ADMIN_ONLY_USERS' });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: open } });
      await tx.auditEvent.create({
        data: {
          id: newId(),
          householdId: actor.householdId,
          actorType: 'HUMAN',
          actorId: actor.userId,
          action: open ? 'instance.registration_opened' : 'instance.registration_closed',
          entityType: 'Instance',
          entityId: actor.householdId,
        },
      });
    });
    return this.view(actor.userId);
  }
}
